using UnityEngine;

/// <summary>Calls Bench.cs once per frame in Play mode; a component cannot live in an Editor folder.</summary>
public class BenchRunner : MonoBehaviour
{
    public static System.Action Tick;
    void Update() { Tick?.Invoke(); }
}
