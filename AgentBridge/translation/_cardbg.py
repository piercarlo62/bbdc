import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")
# Find the card background color on page 11
p = doc[10]
for d in p.get_drawings():
    f = d.get("fill")
    r = d["rect"]
    # Look for the card bg (large rect, light color)
    if f and r.width > 200 and r.height > 50 and r.y0 < 230 and r.y1 > 220:
        print(f"  card bg: fill=({f[0]:.3f},{f[1]:.3f},{f[2]:.3f}) rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f})")
# Also check page 15
p = doc[14]
for d in p.get_drawings():
    f = d.get("fill")
    r = d["rect"]
    if f and r.width > 200 and r.height > 30 and r.y0 < 350 and r.y1 > 340:
        print(f"  p15 card bg: fill=({f[0]:.3f},{f[1]:.3f},{f[2]:.3f}) rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f})")
