import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")
# For each pill, find text spans that overlap its rect
pills = {
    11: [(146.2,229.5,240.8,243.0),(424.5,229.5,522.8,243.0)],
    15: [(132.0,347.2,211.5,360.8)]
}
for pn, rects in pills.items():
    p=doc[pn-1]
    for rx0,ry0,rx1,ry1 in rects:
        print(f"\n=== Page {pn} pill ({rx0},{ry0})-({rx1},{ry1}) ===")
        for b in p.get_text("dict")["blocks"]:
            for l in b.get("lines",[]):
                for s in l["spans"]:
                    sx0,sy0,sx1,sy1 = s["bbox"]
                    # overlap check
                    if not (sx1 < rx0 or sx0 > rx1 or sy1 < ry0 or sy0 > ry1):
                        print(f"  span: '{s['text'].strip()}' bbox=({sx0:.1f},{sy0:.1f},{sx1:.1f},{sy1:.1f}) size={s['size']:.1f} font={s['font']}")
