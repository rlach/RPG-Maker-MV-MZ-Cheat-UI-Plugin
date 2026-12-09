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

with contextlib.redirect_stdout(sys.stderr):
    import numpy as np
    from PIL import Image
    from paddleocr import TextDetection

    import paddle

    requested_device = sys.argv[2] if len(sys.argv) > 2 else "auto"
    min_score = float(sys.argv[3]) if len(sys.argv) > 3 else 0.65
    device = requested_device
    if device == "auto":
        device = "gpu:0" if paddle.is_compiled_with_cuda() and paddle.device.cuda.device_count() else "cpu"
    print(json.dumps({"event": "loading", "device": device}), file=sys.__stdout__, flush=True)
    model = TextDetection(model_name=sys.argv[1], device=device, enable_mkldnn=False,
                          limit_type="max", limit_side_len=1920 if device.startswith("gpu") else 960, box_thresh=min_score)

print(json.dumps({"event": "ready", "device": device}), flush=True)

for line in sys.stdin:
    try:
        with contextlib.redirect_stdout(sys.stderr):
            with Image.open(io.BytesIO(base64.b64decode(line))) as source:
                image = Image.new("RGBA", source.size, (255, 0, 255, 255))
                image.alpha_composite(source.convert("RGBA"))
            pixels = np.asarray(image.convert("RGB"))[:, :, ::-1].copy()
            start = perf_counter()
            result = model.predict(pixels)[0]
            polygons = [points.tolist() for points in result["dt_polys"]]
        print(json.dumps({"polygons": polygons, "scores": [float(score) for score in result["dt_scores"]], "device": device, "seconds": perf_counter() - start}), flush=True)
    except Exception as error:
        print(json.dumps({"error": str(error)}), flush=True)
