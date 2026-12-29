"""Run with python tools/blender-trains/py/test_train_indices.py."""

import unittest

import numpy as np

from train_indices import compact_train_buffers, prune_collapsed_triangles


class TrainIndexTest(unittest.TestCase):
    def setUp(self):
        # Shared triangle 0 collapses in both meshes, triangle 1 only in
        # the first. The last is a very thin but nonzero triangle in both.
        first = np.array([[0, 0, 0], [0, 0, 0], [1, 0, 0], [1, 0, 0],
                          [0, 1e-12, 0]], dtype="<f4")
        second = first.copy()
        second[3, 1] = 1
        indices = np.array([0, 1, 2, 0, 2, 3, 0, 2, 4], dtype="<u2")
        self.binary = first.tobytes() + second.tobytes() + indices.tobytes() + b"\0\0clip"
        self.group = [{"attributes": {"POSITION": i}, "indices": 2} for i in range(2)]
        self.doc = {
            "meshes": [{"primitives": self.group}],
            "buffers": [{"byteLength": len(self.binary)}],
            "bufferViews": [{"byteOffset": offset, "byteLength": length}
                            for offset, length in [(0, 60), (60, 60), (120, 18), (140, 4)]],
            "accessors": [{"bufferView": i, "componentType": 5126, "count": 5}
                          for i in range(2)] + [{"bufferView": 2, "componentType": 5123, "count": 9}],
        }

    def test_shared_indices_and_alignment(self):
        packed, removed = prune_collapsed_triangles(self.doc, self.binary)
        self.assertEqual(removed, 2)
        self.assertEqual(self.doc["accessors"][2]["count"], 6)
        self.assertEqual(packed, self.binary[:120] + self.binary[126:138] + b"clip")
        self.assertEqual(self.doc["bufferViews"][3]["byteOffset"], 132)
        self.assertEqual(prune_collapsed_triangles(self.doc, packed), (packed, 0))

    def test_morph_target_protects_shared_indices(self):
        self.group[1]["targets"] = [{"POSITION": 1}]
        self.assertEqual(prune_collapsed_triangles(self.doc, self.binary), (self.binary, 0))

    def test_compact_preserves_split_normals_and_corner_order(self):
        self.group.pop()
        self.group[0]["attributes"]["NORMAL"] = 1
        packed = compact_train_buffers(self.doc, self.binary)
        # Vertices 0 and 1 match. Vertices 2 and 3 share a position only.
        self.assertEqual([a["count"] for a in self.doc["accessors"]], [4, 4, 9])
        self.assertEqual(np.frombuffer(packed, "<u2", 9, 96).tolist(),
                         [0, 0, 1, 0, 1, 2, 0, 1, 3])
        self.assertEqual(packed[-4:], b"clip")
        self.assertEqual(compact_train_buffers(self.doc, packed), packed)

    def test_duplicate_views_share_bytes_without_remapping_shared_indices(self):
        binary = self.binary[:60] * 2 + self.binary[120:]
        packed = compact_train_buffers(self.doc, binary)
        self.assertEqual(packed, binary[60:])
        self.assertEqual([v["byteOffset"] for v in self.doc["bufferViews"]], [0, 0, 60, 80])
        self.assertEqual([a["count"] for a in self.doc["accessors"]], [5, 5, 9])


if __name__ == "__main__":
    unittest.main()
