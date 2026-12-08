import numpy as np, subprocess, glob, os
for f in sorted(glob.glob("frame-*.png")):
    raw = subprocess.check_output(["ffmpeg","-v","error","-i",f,"-f","rawvideo","-pix_fmt","gray","-"])
    a = np.frombuffer(raw, dtype=np.uint8).reshape(480,854).astype(np.float32)
    lum = a.mean()
    contrast = a.std()
    lower = a[300:470, 100:754]
    gy, gx = np.gradient(lower)
    g = np.hypot(gx, gy)
    p50, p95 = np.percentile(g, 50), np.percentile(g, 95)
    print(f"{f}: mean {lum:5.1f}  std {contrast:5.1f}  grad p50 {p50:5.2f}  p95 {p95:5.1f}")
