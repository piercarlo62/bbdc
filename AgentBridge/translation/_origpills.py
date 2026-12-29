import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI.pdf")
# Original Italian page 11 and 15
p=doc[10]
print("=== ORIGINAL Page 11 pills ===")
for d in p.get_drawings():
    f=d.get("fill")
    r=d["rect"]
    if f and abs(f[0]-0.16)<0.05 and r.height>10 and r.height<20:
        print(f"  pill rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) w={r.width:.1f} h={r.height:.1f}")
print("=== ORIGINAL Page 11 headings ===")
for b in p.get_text("dict")["blocks"]:
    for l in b.get("lines",[]):
        y=l["bbox"][1]
        if 225<y<245:
            txt="".join(s["text"] for s in l["spans"])
            print(f"  bbox=({l['bbox'][0]:.1f},{y:.1f},{l['bbox'][2]:.1f},{l['bbox'][3]:.1f}) '{txt}'")

p15=doc[14]
print("\n=== ORIGINAL Page 15 pill ===")
for d in p15.get_drawings():
    f=d.get("fill")
    r=d["rect"]
    if f and abs(f[0]-0.16)<0.05 and r.height>10 and r.height<20:
        print(f"  pill rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) w={r.width:.1f} h={r.height:.1f}")
print("=== ORIGINAL Page 15 heading ===")
for b in p15.get_text("dict")["blocks"]:
    for l in b.get("lines",[]):
        y=l["bbox"][1]
        if 343<y<362:
            txt="".join(s["text"] for s in l["spans"])
            print(f"  bbox=({l['bbox'][0]:.1f},{y:.1f},{l['bbox'][2]:.1f},{l['bbox'][3]:.1f}) '{txt}'")
