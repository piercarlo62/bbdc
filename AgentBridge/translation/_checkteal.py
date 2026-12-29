import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")
# Check: are the old pills still there (behind the new ones)?
for pn in (11, 15):
    p = doc[pn-1]
    print(f"\n=== Page {pn} teal drawings ===")
    for d in p.get_drawings():
        f = d.get("fill")
        r = d["rect"]
        if f and abs(f[0]-0.16) < 0.05 and r.height > 10 and r.height < 25:
            print(f"  teal rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) w={r.width:.1f} h={r.height:.1f}")
