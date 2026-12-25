"""
Local models, run with ONNX Runtime instead of PyTorch.

  - civic_yolo11n.onnx : the project's YOLO11n civic-hazard detector (9 classes)
  - minilm.onnx        : all-MiniLM-L6-v2 sentence embeddings (384 dimensions)

Same weights as the PyTorch versions, but the runtime is tens of MB rather than
gigabytes, which is what lets the API fit on a free hosting plan. Models load on
first use.
"""
import logging
import os
import threading
from types import SimpleNamespace
from typing import List, Optional, Sequence, Union

import numpy as np

logger = logging.getLogger(__name__)

MODEL_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "ml_models"))


def _session(filename: str):
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = max(1, min(4, os.cpu_count() or 1))
    return ort.InferenceSession(
        os.path.join(MODEL_DIR, filename), options, providers=["CPUExecutionProvider"]
    )


class SentenceEncoder:
    """Text to unit-length embedding. `encode` accepts one string or a list."""

    def __init__(self):
        self._lock = threading.Lock()
        self._session = None
        self._tokenizer = None

    def _load(self):
        if self._session is None:
            with self._lock:
                if self._session is None:
                    from tokenizers import Tokenizer

                    tokenizer = Tokenizer.from_file(os.path.join(MODEL_DIR, "minilm-tokenizer.json"))
                    tokenizer.enable_truncation(256)
                    tokenizer.enable_padding()
                    self._tokenizer = tokenizer
                    self._session = _session("minilm.onnx")

    def encode(self, texts: Union[str, Sequence[str]], **_ignored) -> np.ndarray:
        self._load()
        single = isinstance(texts, str)
        batch = self._tokenizer.encode_batch([texts] if single else list(texts))
        output = self._session.run(None, {
            "input_ids": np.array([e.ids for e in batch], dtype=np.int64),
            "attention_mask": np.array([e.attention_mask for e in batch], dtype=np.int64),
            "token_type_ids": np.array([e.type_ids for e in batch], dtype=np.int64),
        })[0]
        return output[0] if single else output


def cos_sim(a, b) -> np.ndarray:
    """Cosine similarity matrix between two vectors or two stacks of vectors."""
    a = np.atleast_2d(np.asarray(a, dtype=np.float32))
    b = np.atleast_2d(np.asarray(b, dtype=np.float32))
    a = a / np.clip(np.linalg.norm(a, axis=1, keepdims=True), 1e-9, None)
    b = b / np.clip(np.linalg.norm(b, axis=1, keepdims=True), 1e-9, None)
    return a @ b.T


util = SimpleNamespace(cos_sim=cos_sim)


class CivicDetector:
    """YOLO11n civic-hazard detector: letterbox, inference and non-maximum suppression."""

    names = {
        0: "pothole", 1: "garbage", 2: "fallen_tree", 3: "streetlight", 4: "water_leak",
        5: "road_crack", 6: "damaged_road_sign", 7: "graffiti", 8: "damaged_electrical_pole",
    }

    def __init__(self, size: int = 640, conf: float = 0.25, iou: float = 0.70):
        self.size, self.conf, self.iou = size, conf, iou
        self._lock = threading.Lock()
        self._session = None

    def _load(self):
        if self._session is None:
            with self._lock:
                if self._session is None:
                    self._session = _session("civic_yolo11n.onnx")

    def detect(self, image_path: str) -> List[dict]:
        """Returns [{label, confidence, box}], most confident first."""
        from PIL import Image, ImageOps

        self._load()
        with Image.open(image_path) as opened:
            rgb = ImageOps.exif_transpose(opened).convert("RGB")

        width, height = rgb.size
        scale = min(self.size / width, self.size / height)
        new_w, new_h = max(1, round(width * scale)), max(1, round(height * scale))
        left, top = round((self.size - new_w) / 2 - 0.1), round((self.size - new_h) / 2 - 0.1)
        canvas = Image.new("RGB", (self.size, self.size), (114, 114, 114))
        canvas.paste(rgb.resize((new_w, new_h), Image.Resampling.BILINEAR), (left, top))
        tensor = np.asarray(canvas, dtype=np.float32).transpose(2, 0, 1)[None] / 255.0

        rows = self._session.run(None, {self._session.get_inputs()[0].name: tensor})[0][0].T
        scores = rows[:, 4:]
        classes = scores.argmax(1)
        confidence = scores.max(1)
        keep = confidence > self.conf
        rows, classes, confidence = rows[keep], classes[keep], confidence[keep]
        if not len(rows):
            return []

        centre, half = rows[:, :2], rows[:, 2:4] / 2
        boxes = np.concatenate([centre - half, centre + half], axis=1)
        boxes = (boxes - np.array([left, top, left, top])) / scale
        boxes[:, [0, 2]] = boxes[:, [0, 2]].clip(0, width)
        boxes[:, [1, 3]] = boxes[:, [1, 3]].clip(0, height)

        return [
            {
                "label": self.names[int(classes[i])],
                "confidence": round(float(confidence[i]), 3),
                "box": [round(float(v), 1) for v in boxes[i]],
            }
            for i in self._nms(boxes, confidence, classes)
        ]

    def _nms(self, boxes, confidence, classes) -> List[int]:
        area = np.clip(boxes[:, 2] - boxes[:, 0], 0, None) * np.clip(boxes[:, 3] - boxes[:, 1], 0, None)
        order = confidence.argsort()[::-1]
        kept: List[int] = []
        while len(order):
            i, rest = order[0], order[1:]
            kept.append(int(i))
            top_left = np.maximum(boxes[i, :2], boxes[rest, :2])
            bottom_right = np.minimum(boxes[i, 2:], boxes[rest, 2:])
            overlap = np.clip(bottom_right - top_left, 0, None).prod(1)
            iou = overlap / np.clip(area[i] + area[rest] - overlap, 1e-9, None)
            order = rest[(iou <= self.iou) | (classes[rest] != classes[i])]
        return kept


def _available(filename: str) -> bool:
    if os.path.exists(os.path.join(MODEL_DIR, filename)):
        return True
    logger.error("Model file %s is missing from %s; that feature is disabled.", filename, MODEL_DIR)
    return False


encoder_model: Optional[SentenceEncoder] = SentenceEncoder() if _available("minilm.onnx") else None
yolo_model: Optional[CivicDetector] = CivicDetector() if _available("civic_yolo11n.onnx") else None
