using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEngine;

namespace ParticleWeb
{
    /// <summary>
    /// The shader that Unity writes for a Shader Graph: the text behind "View Generated Shader" of its Inspector. All of that is internal to the package of Shader Graph,
    /// so it is reached by name, and arguments are given by the names of the parameters: those differ between versions.
    /// </summary>
    static class GraphSource
    {
        const BindingFlags All = BindingFlags.Instance | BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic;

        /// <summary>null if it cannot be had; `why` says the reason then.</summary>
        public static string Text(string path, out string why) => Text(path, out why, out _);
        /// <summary>`pictures`: those that are chosen on a node instead of in the material, by the name of the property that Unity makes for them.</summary>
        public static string Text(string path, out string why, out Dictionary<string, Texture> pictures)
        {
            why = null; pictures = new Dictionary<string, Texture>();
            Action close = null;
            try
            {
                var lib = AppDomain.CurrentDomain.GetAssemblies().FirstOrDefault(a => a.GetName().Name == "Unity.ShaderGraph.Editor");
                if (lib == null) { why = "專案沒有安裝 Shader Graph"; return null; }
                Type Find(string name) => lib.GetType("UnityEditor.ShaderGraph." + name) ?? lib.GetTypes().First(t => t.Name == name);
                Type data = Find("GraphData"), generator = Find("Generator"), mode = Find("GenerationMode");
                var graph = Activator.CreateInstance(data, true);
                data.GetProperty("assetGuid", All).SetValue(graph, AssetDatabase.AssetPathToGUID(path));
                data.GetProperty("messageManager", All).SetValue(graph, Activator.CreateInstance(Find("MessageManager"), true));
                var read = Find("Serialization.MultiJson").GetMethods(All).First(m => m.Name == "Deserialize" && m.IsGenericMethodDefinition).MakeGenericMethod(data);
                read.Invoke(null, Fill(read.GetParameters(), p => p.Position == 0 ? graph : p.Position == 1 ? File.ReadAllText(Path.GetFullPath(path)) : null));
                // It listens to the preferences from here on, which would keep it in memory.
                close = () => data.GetMethod("OnDisable", All, null, Type.EmptyTypes, null)?.Invoke(graph, null);
                data.GetMethod("OnEnable", All, null, Type.EmptyTypes, null).Invoke(graph, null);
                data.GetMethod("ValidateGraph", All, null, Type.EmptyTypes, null).Invoke(graph, null);
                var make = generator.GetConstructors(All).OrderByDescending(c => c.GetParameters().Length).First();
                var made = make.Invoke(Fill(make.GetParameters(), p => p.Name == "graphData" ? graph : p.Name == "mode" ? Enum.Parse(mode, "ForReals") : p.Name == "primaryShaderName" || p.Name == "name" ? Path.GetFileNameWithoutExtension(path) : p.Name == "humanReadable" ? (object)true : null));
                var text = (string)generator.GetProperty("generatedShader", All).GetValue(made);
                foreach (var one in (IEnumerable)generator.GetProperty("configuredTextures", All).GetValue(made))
                {
                    object Part(string name) => one.GetType().GetField(name, All)?.GetValue(one);
                    if (!(bool)Part("modifiable") && Object(Part("textureId")) is Texture t && t) pictures[(string)Part("name")] = t;
                }
                if (string.IsNullOrEmpty(text)) why = "Unity 沒有產生程式碼";
                return string.IsNullOrEmpty(text) ? null : text;
            }
            catch (Exception e) { while (e is TargetInvocationException && e.InnerException != null) e = e.InnerException; why = e.GetType().Name + "：" + e.Message; return null; }
            finally { try { close?.Invoke(); } catch (Exception) { /* The text is what counts. */ } }
        }

        /// <summary>What an id stands for. Ids were plain numbers up to Unity 6.0.</summary>
        static UnityEngine.Object Object(object id)
        {
            foreach (var m in typeof(EditorUtility).GetMethods(BindingFlags.Static | BindingFlags.Public))
                if ((m.Name == "InstanceIDToObject" || m.Name == "EntityIdToObject") && m.GetParameters().Length == 1 && id != null && m.GetParameters()[0].ParameterType == id.GetType()) return (UnityEngine.Object)m.Invoke(null, new[] { id });
            return null;
        }

        static object[] Fill(ParameterInfo[] list, Func<ParameterInfo, object> own) => list.Select(p => own(p) ?? (p.HasDefaultValue ? p.DefaultValue : p.ParameterType.IsValueType ? Activator.CreateInstance(p.ParameterType) : null)).ToArray();
    }
}
