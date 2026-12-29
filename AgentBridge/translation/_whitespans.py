import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")
# Find the white text spans (the ones that should be on the pill)
for pn in (11, 15):
    p=doc[pn-1]
    print(f"\n=== Page {pn}: white spans in heading area ===")
    for b in p.get_text("dict")["blocks"]:
        for l in b.get("lines",[]):
            for s in l["spans"]:
                c = s.get("color", 0)
                # white = 16777215 (0xFFFFFF)
                if c == 16777215:
                    print(f"  '{s['text'].strip()}' bbox=({s['bbox'][0]:.1f},{s['bbox'][1]:.1f},{s['bbox'][2]:.1f},{s['bbox'][3]:.1f}) size={s['size']:.1f}")
    print(f"  Current pills:")
    for d in p.get_drawings():
        f=d.get("fill")
        r=d["rect"]
        if f and abs(f[0]-0.16)<0.05 and r.height>10 and r.height<20:
            print(f"    pill rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) w={r.width:.1f} h={r.height:.1f}")
