using UnityEngine;
using UnityEngine.UI;
using System.Collections;

namespace Metro {
    public class BootstrapCounter : MonoBehaviour {
        public Text label;
        int clicks;
        IEnumerator Start() {
            Refresh();
            yield return new WaitForEndOfFrame();
        }
        public void Click() {
            clicks++;
            Refresh();
        }
        public void InputChanged(string value) { }
        void Refresh() { if (label != null) label.text = "Station Designer  车站设计师\nClicks / 点击: " + clicks; }
    }
}
