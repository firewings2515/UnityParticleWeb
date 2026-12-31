// One over a lifetime, as Unity works it out: from the estimate of the processor (RCPPS), made better twice.
// Intel and AMD estimate differently, so that one in five lifetimes comes out one bit apart. For a particle that lives a whole
// number of steps this decides whether it is still there in the last one (docs/BENCH.md).

export type Processor = 'intel' | 'amd';

/** Of AMD, measured on a Ryzen 5 5500GT: how each of 4096 estimates differs from the middle of its stretch, three to a sign. */
const AMD =
  '1ddhqiddeqo4ddqq1dc4ddqqeqphpdqqaddhddqdeqdhpdqmepdhddmddddhpdpdqqmhmhqpemehpdmdemd4911adeccddmp444dgeennqoddmmmgghhhennnnmpppppgggggdddddammmmdhhgggenneedpmmdcggd438nned9adgnh3dng' +
  'qj4gngoaddngdgnqqj4ddgmdngngdgngndegngmdndddgqqqndegmddnngnggqqgnhhqngmnqgnd44eehdmnnqocddggdeeehdmmnnmggggpddeeeaaddddgggggdddddddddddggggdeeeeddmmdddddccchhhed9d4decdmgemdphepmhe' +
  'mqgemphndphdpdeddedqnpqndpedgdqhmqdddcdadgddcdeddd4dmcdaddd1c5qemeddddpdqdhqhmaddmdgdepdhdeqdhmdqmepdepdhddhdddddaepdqpdhddddhmdqmdcddc0qddd1hmddaepddcddddddmdddddeqqqqddddqmdddddd' +
  'dddeqqqqqmdddddddddddddddddddddddddddddddhqqqqqpdddddddddddgddddeqqq90ddddddddddepddddqmdddhpdddepdddddddd94ddddeqpdddmddhdhqpddedddmdqmddc4dc1epdqpdqmhqi4d1dc1d9dddqmhqdhmeqdemdpd' +
  'dddddghqeqdemdmdcdc4c4hdedeeqdqdddd4d4gddddepdmdad4ddcdaddd4cdddad4cddqephmhdpemedgdmcdad4dhdpemdddcddqemgddcdacemgddgqemhddcd19eddcd4dgedmdemphdmpheddgedmdedmgcddddd44aceeemphddmg' +
  'dd4dacdeemmgcdd4adggeddaacc4ddmdagghedddddggdeeeemmmmppgghhheeennmmmpppggghheeeeeddddmmdddddaaaaadmmmmmdddddnnnnnmmdddd4444433ccdddgddmmnneh44ccddddddmdeedgggmmnnehhgocaaa443ccdaa4' +
  '43ccaaa4hgpmnnegggmmeedgddddddad4cdpnnhggdmeddad4cdmneggddddaeeggmmddad4ggmedda43camddd4ggmedhnhgmmcda43gdddaedgddca4cad3dd4da4dadcadcdd3dd3da3da3dngpnggnggnddnddmddddd3dd3aegnegmd' +
  'dmdd3dd3a5gnddmddcadgnddnddca4dngddgdda3a4gmdddnggngdda3a4gmdddngdddhqngnddca3add3a3gndddegmdddngdddgndddd';
const middle = (cells: number) => Uint16Array.from({ length: cells }, (_, i) => Math.round(8192 * 2 * cells / (2 * cells + 2 * i + 1)));
const amd = middle(4096).map((v, i) => v + Math.floor(parseInt(AMD[Math.floor(i / 3)], 27) / 3 ** (2 - i % 3)) % 3 - 1);
/** Of Intel: 2048 estimates, each right in the middle of its stretch. */
const TABLES = { intel: middle(2048), amd };

const f = Math.fround, number = new Float32Array(1), bits = new Int32Array(number.buffer), NEARLY_TWO = f(2.0000005);
let processor: Processor = 'intel';
export const currentProcessor = () => processor;
/** Which one Unity ran on. Counts for particles born from now on. */
export function setProcessor(p: Processor) { processor = p; }

export function reciprocal(v: number, on: Processor = processor): number {
  if (!(v > 1e-30 && v < 1e30)) return f(1 / v);
  number[0] = v;
  const b = bits[0], t = TABLES[on], x = t[(b >>> (on === 'amd' ? 11 : 12)) & (t.length - 1)] / 8192 * 2 ** (127 - (b >>> 23)), y = f(x * f(NEARLY_TWO - f(v * x)));
  return f(y * f(2 - f(v * y)));
}
/** The next number of 32 bits, `by` places on. */
export function beside(v: number, by: number): number { number[0] = v; bits[0] += by; return number[0]; }
