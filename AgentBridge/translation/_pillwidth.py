import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")

# Page 11 pill 1: "Start package up to 25 employees"
# Current pill: (146.2,229.5)-(240.8,243.0)  width=94.5
# Text spans from x=110.8 to x=216.2, so text is 105.4 wide, pill only 94.5
# The text starts at 110.8 but pill starts at 146.2 — text overflows LEFT too!

# Let me get the full text bbox for each pill's heading
p=doc[10]  # page 11
print("=== Page 11 full heading lines ===")
for b in p.get_text("dict")["blocks"]:
    for l in b.get("lines",[]):
        y=l["bbox"][1]
        if 225<y<245:
            txt="".join(s["text"] for s in l["spans"])
            print(f"  line bbox=({l['bbox'][0]:.1f},{y:.1f},{l['bbox'][2]:.1f},{l['bbox'][3]:.1f}) '{txt}'")

print("\n=== Page 11 second heading ===")
for b in p.get_text("dict")["blocks"]:
    for l in b.get("lines",[]):
        y=l["bbox"][1]
        if 225<y<245 and l["bbox"][0]>300:
            txt="".join(s["text"] for s in l["spans"])
            print(f"  line bbox=({l['bbox'][0]:.1f},{y:.1f},{l['bbox'][2]:.1f},{l['bbox'][3]:.1f}) '{txt}'")

p15=doc[14]
print("\n=== Page 15 UNI PdR heading ===")
for b in p15.get_text("dict")["blocks"]:
    for l in b.get("lines",[]):
        y=l["bbox"][1]
        if 343<y<362:
            txt="".join(s["text"] for s in l["spans"])
            print(f"  line bbox=({l['bbox'][0]:.1f},{y:.1f},{l['bbox'][2]:.1f},{l['bbox'][3]:.1f}) '{txt}'")
