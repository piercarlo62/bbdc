import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")
# Render the badge areas
pix = doc[10].get_pixmap(dpi=200, clip=pymupdf.Rect(40, 220, 540, 250))
pix.save(r"C:\Users\pierc\MCV\AgentBridge\translation\_p11_fixed.png")
pix = doc[14].get_pixmap(dpi=200, clip=pymupdf.Rect(40, 338, 540, 368))
pix.save(r"C:\Users\pierc\MCV\AgentBridge\translation\_p15_fixed.png")
print("rendered")
# Also check: what's the text extent now?
for pn in (11, 15):
    p = doc[pn-1]
    print(f"\nPage {pn} heading text:")
    for b in p.get_text("dict")["blocks"]:
        for l in b.get("lines",[]):
            y = l["bbox"][1]
            if (pn==11 and 225<y<245) or (pn==15 and 343<y<362):
                txt = "".join(s["text"] for s in l["spans"])
                colors = [hex(s.get("color",0)) for s in l["spans"]]
                print(f"  bbox=({l['bbox'][0]:.1f},{y:.1f},{l['bbox'][2]:.1f},{l['bbox'][3]:.1f}) '{txt}' colors={colors}")
