import unittest
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from detector import CivicDetector
from gps import GpsResolver, parse_csv_track, parse_gpx_track
from tracker import CentroidTracker


class TestAiService(unittest.TestCase):
    def test_centroid_tracker_deduplicates_close_frames(self):
        tracker = CentroidTracker(max_distance_px=50.0, max_missed_frames=10)
        frame1 = [{"className": "pothole", "confidence": 0.9, "bbox": [100, 100, 80, 60]}]
        frame2 = [{"className": "pothole", "confidence": 0.91, "bbox": [105, 102, 80, 60]}]
        frame3 = [{"className": "pothole", "confidence": 0.88, "bbox": [400, 300, 80, 60]}]

        self.assertEqual(len(tracker.update(frame1, frame_index=0)), 1)
        self.assertEqual(len(tracker.update(frame2, frame_index=1)), 0)
        self.assertEqual(len(tracker.update(frame3, frame_index=2)), 1)

    def test_gps_csv_and_interpolation(self):
        csv_data = "time_sec,lat,lng\n0,19.080,72.840\n10,19.090,72.850\n"
        pts = parse_csv_track(csv_data)
        self.assertEqual(len(pts), 2)
        resolver = GpsResolver(track=pts)
        lat, lng = resolver.at_time(5)
        self.assertAlmostEqual(lat, 19.085, places=4)
        self.assertAlmostEqual(lng, 72.845, places=4)

    def test_gps_gpx_parsing(self):
        gpx = '<gpx><trk><trkseg><trkpt lat="19.081" lon="72.841"/><trkpt lat="19.082" lon="72.842"/></trkseg></trk></gpx>'
        pts = parse_gpx_track(gpx)
        self.assertEqual(len(pts), 2)
        self.assertAlmostEqual(pts[1].lat, 19.082, places=4)

    def test_mock_detector_respects_threshold(self):
        det = CivicDetector(mock_mode=True, confidence_threshold=0.5)
        results = det.detect_bytes(b"fake-frame-bytes", seed_idx=1)
        self.assertGreaterEqual(len(results), 1)
        self.assertIn("bbox", results[0])
        self.assertGreaterEqual(results[0]["confidence"], 0.5)


if __name__ == "__main__":
    unittest.main()
