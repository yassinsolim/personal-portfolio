"""the room's blockout and label scripts, without blender or pillow.

  python -m unittest discover -s scripts/test
"""
import ast
import math
import unittest
from pathlib import Path
from unittest import mock

ROOM = Path(__file__).resolve().parents[1] / 'room'


def function(script, name, **scope):
    """one function out of a script that can't be imported here"""
    tree = ast.parse((ROOM / script).read_text(encoding='utf-8'))
    tree.body = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name]
    exec(compile(tree, script, 'exec'), scope)
    return scope[name]


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


class CylinderTest(unittest.TestCase):
    def setUp(self):
        scope = {name: mock.MagicMock() for name in ('bpy', 'Matrix', 'material', 'link', 'to_blender_basis')}
        function('blockout.py', 'cylinder', math=math, **scope)('c', 1, 1, (0, 0, 0), 'desk', segments=12)
        from_pydata = scope['bpy'].data.meshes.new.return_value.from_pydata
        self.verts, _, self.faces = from_pydata.call_args.args

    def test_every_face_points_out(self):
        self.assertEqual(len(self.faces), 14)
        for face in self.faces:
            points = [self.verts[i] for i in face]
            middle = [sum(axis) / len(points) for axis in zip(*points)]
            edges = [[b - a for a, b in zip(points[0], p)] for p in points[1:3]]
            # the cylinder is centred on the origin
            outward = sum(n * m for n, m in zip(cross(*edges), middle))
            self.assertGreater(outward, 0, face)


class PlaceColumnTest(unittest.TestCase):
    def place(self, anchors, top=60, bottom=892, gap=8, height=30):
        items = [{'y': y, 'bh': height} for y in anchors]
        function('label_renders.py', 'place_column')(items, top, bottom, gap)
        return [item['by'] for item in items]

    def assert_spread(self, boxes, top=60, bottom=892, gap=8, height=30):
        self.assertGreaterEqual(boxes[0], top)
        self.assertLessEqual(boxes[-1] + height, bottom)
        for above, below in zip(boxes, boxes[1:]):
            self.assertGreaterEqual(below - above, height + gap)

    def test_a_crowded_bottom_leaves_the_top_apart(self):
        boxes = self.place([70, 110, 860, 870, 880, 885, 890])
        self.assert_spread(boxes)
        # there was room for these where they were
        self.assertEqual(boxes[:2], [60, 98])

    def test_boxes_with_room_sit_at_their_anchors(self):
        self.assertEqual(self.place([200, 400, 600]), [185, 385, 585])


if __name__ == '__main__':
    unittest.main()
