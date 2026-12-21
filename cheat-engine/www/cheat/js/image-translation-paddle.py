"""Log diagnostics to stderr and return one JSON response per input image."""
import base64
import contextlib
import io
import json
import os
from pathlib import Path
import sys
from time import perf_counter

os.environ.setdefault("PADDLE_PDX_CACHE_HOME", str(Path(sys.executable).parents[2] / "cache"))

model_cache = Path(os.environ["PADDLE_PDX_CACHE_HOME"]) / "official_models"
recognition_name = "PP-OCRv6_medium_rec"
if all((model_cache / name / "inference.pdiparams").is_file() for name in (sys.argv[1], recognition_name)):
    os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")

with contextlib.redirect_stdout(sys.stderr):
    import numpy as np
    from PIL import Image
    from paddleocr import TextDetection, TextRecognition
    from paddlex.inference.pipelines.components import CropByPolys

    import paddle

    requested_device = sys.argv[2] if len(sys.argv) > 2 else "auto"
    min_score = float(sys.argv[3]) if len(sys.argv) > 3 else 0.65
    device = requested_device
    if device == "auto":
        device = "gpu:0" if paddle.is_compiled_with_cuda() and paddle.device.cuda.device_count() else "cpu"
    print(json.dumps({"event": "loading", "device": device}), file=sys.__stdout__, flush=True)
    model = TextDetection(model_name=sys.argv[1], device=device, enable_mkldnn=False,
                          limit_type="max", limit_side_len=1920 if device.startswith("gpu") else 960, box_thresh=min_score)
    recognition = TextRecognition(model_name=recognition_name, device=device, enable_mkldnn=False)
    crop_by_polys = CropByPolys(det_box_type="quad")

print(json.dumps({"event": "ready", "device": device}), flush=True)


def detect(image):
    pixels = np.asarray(image.convert("RGB"))[:, :, ::-1].copy()
    return model.predict(pixels)[0]


def recognize(image, polygons):
    texts = [""] * len(polygons)
    scores = [0.0] * len(polygons)
    if polygons:
        pixels = np.asarray(image.convert("RGB"))[:, :, ::-1].copy()
        crops = list(crop_by_polys(pixels, np.asarray(polygons)))
        valid = [(index, crop) for index, crop in enumerate(crops) if crop.size]
        if valid:
            results = recognition.predict([crop for _, crop in valid], batch_size=8)
            for (index, _), row in zip(valid, results):
                texts[index] = row["rec_text"]
                scores[index] = float(row["rec_score"])
    return texts, scores


for line in sys.stdin:
    try:
        request = json.loads(line) if line.startswith("{") else {"image": line}
        with contextlib.redirect_stdout(sys.stderr):
            with Image.open(io.BytesIO(base64.b64decode(request["image"]))) as source:
                image = Image.new("RGBA", source.size, (255, 0, 255, 255))
                rgba = source.convert("RGBA")
                image.alpha_composite(rgba)
            start = perf_counter()
            if "polygons" in request:
                texts, text_scores = recognize(image, request["polygons"])
                print(json.dumps({"texts": texts, "textScores": text_scores}), file=sys.__stdout__, flush=True)
                continue
            result = detect(image)
            offset_x = offset_y = 0
            if not len(result["dt_polys"]):
                bounds = rgba.getchannel("A").getbbox()
                if bounds:
                    left, top, right, bottom = bounds
                    if (right - left) * (bottom - top) <= image.width * image.height / 4:
                        padding = 16
                        offset_x, offset_y = max(0, left - padding), max(0, top - padding)
                        crop = image.crop((
                            offset_x, offset_y,
                            min(image.width, right + padding), min(image.height, bottom + padding),
                        ))
                        result = detect(crop)
            polygons = [points.tolist() for points in result["dt_polys"]]
            if offset_x or offset_y:
                polygons = [[[x + offset_x, y + offset_y] for x, y in points] for points in polygons]
            texts, text_scores = ([], []) if request.get("detectOnly") else recognize(image, polygons)
        print(json.dumps({"polygons": polygons, "scores": [float(score) for score in result["dt_scores"]],
                          "texts": texts, "textScores": text_scores, "device": device,
                          "seconds": perf_counter() - start}), flush=True)
    except Exception as error:
        print(json.dumps({"error": str(error)}), flush=True)
