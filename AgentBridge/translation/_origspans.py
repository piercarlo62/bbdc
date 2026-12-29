import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI.pdf")
p=doc[10]
print("=== ORIGINAL Page 11: all spans in heading area ===")
for b in p.get_text("dict")["blocks"]:
    for l in b.get("lines",[]):
        y=l["bbox"][1]
        if 225<y<245:
            for s in l["spans"]:
                print(f"  '{s['text']}' bbox=({s['bbox'][0]:.1f},{s['bbox'][1]:.1f},{s['bbox'][2]:.1f},{s['bbox'][3]:.1f}) color={s.get('color','?')} size={s['size']:.1f}")
