import pymupdf

doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")

TEAL = (0.16, 0.48, 0.45)
PADDING_X = 5
PADDING_Y = 2

fixes = {
    11: [
        (128.5, 227.3, 225.9, 241.7),
        (402.1, 227.3, 505.4, 241.7),
    ],
    15: [
        (122.0, 345.0, 202.6, 359.5),
    ]
}

for pn, rects in fixes.items():
    page = doc[pn-1]
    for (tx0, ty0, tx1, ty1) in rects:
        px0 = tx0 - PADDING_X
        py0 = ty0 - PADDING_Y
        px1 = tx1 + PADDING_X
        py1 = ty1 + PADDING_Y
        w = px1 - px0
        h = py1 - py0
        
        # Draw without radius (plain rect) - the original pills were rounded but
        # a rect will still cover the old pill and look acceptable
        rect = pymupdf.Rect(px0, py0, px1, py1)
        page.draw_rect(rect, color=None, fill=TEAL, width=0)
        
        print(f"Page {pn}: drew pill ({px0:.1f},{py0:.1f})-({px1:.1f},{py1:.1f}) w={w:.1f} h={h:.1f}")

doc.saveIncr()
print("\nSaved.")
