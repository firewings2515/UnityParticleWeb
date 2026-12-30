import type { Viewport } from '../render/viewport';
import { fmt, h } from './dom';
import { numberInput } from './fields';

/** Projection, Position and Rotation as in the Inspector of Unity's Camera. */
export function cameraPanel(viewport: Viewport, changed: () => void = () => {}): HTMLElement {
  const row = (name: string, ...els: HTMLElement[]) => h('div', { className: 'row' }, h('span', { className: 'label' }, name), h('div', { className: 'control' }, ...els));
  const kind = h('select', { ariaLabel: 'Projection' }, ...['Perspective', 'Orthographic'].map(k => h('option', { value: k }, k)));
  kind.value = viewport.orthographic ? 'Orthographic' : 'Perspective';
  const size = row('Size', numberInput(() => viewport.size, v => { viewport.size = v; changed(); }, { min: 0.001, max: 1000, step: 0.1, label: 'Orthographic Size' }));
  const fov = row('Field of View', numberInput(() => viewport.fov, v => { viewport.fov = v; changed(); }, { min: 1, max: 179, step: 1, label: 'Field of View' }));
  const which = () => { size.style.display = viewport.orthographic ? '' : 'none'; fov.style.display = viewport.orthographic ? 'none' : ''; };
  kind.onchange = () => { viewport.orthographic = kind.value === 'Orthographic'; size.querySelector('input')!.value = fmt(viewport.size); which(); changed(); };
  which();
  const axes = (part: 'position' | 'rotation', name: string) => row(name, h('div', { className: 'split' }, ...(['x', 'y', 'z'] as const).map(k => h('label', { className: 'vec' }, h('span', { className: 'axis' }, k.toUpperCase()),
    numberInput(() => viewport.cameraPose[part][k], v => { const pose = viewport.cameraPose; pose[part][k] = v; viewport.cameraPose = pose; changed(); }, { step: part === 'position' ? 0.1 : 1, label: `Camera ${name} ${k.toUpperCase()}` })))));
  return h('div', { className: 'menu' }, row('Projection', kind), size, fov, axes('position', 'Position'), axes('rotation', 'Rotation'));
}
