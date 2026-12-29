import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")
# find teal pill shapes: filled vector paths with a teal-ish color, on each page
for i,p in enumerate(doc):
    for d in p.get_drawings():
        f=d.get("fill")
        r=d["rect"]
        if f and r.width>40 and r.height>10 and r.height<40:
            # teal ~ (0.18,0.45,0.42)
            print(f"p{i+1}: fill=({f[0]:.2f},{f[1]:.2f},{f[2]:.2f}) rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) w={r.width:.1f} h={r.height:.1f}")
