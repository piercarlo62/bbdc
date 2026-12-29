import pymupdf

doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")

TEAL = (0.16, 0.48, 0.45)
WHITE = (1, 1, 1)
PADDING_X = 5
PADDING_Y = 2

# Old pill rects (from the original Italian layout)
old_pills = {
    11: [
        pymupdf.Rect(146.2, 229.5, 240.8, 243.0),
        pymupdf.Rect(424.5, 229.5, 522.8, 243.0),
    ],
    15: [
        pymupdf.Rect(132.0, 347.2, 211.5, 360.8),
    ]
}

# New pill rects (covering the white English text)
new_pills = {
    11: [
        (128.5, 227.3, 225.9, 241.7),  # "up to 25 employees"
        (402.1, 227.3, 505.4, 241.7),  # "up to 150 employees"
    ],
    15: [
        (122.0, 345.0, 202.6, 359.5),  # "Gender Equality"
    ]
}

for pn in (11, 15):
    page = doc[pn-1]
    
    # Step 1: cover old pills with white rectangles (slightly larger to ensure full coverage)
    for old_rect in old_pills[pn]:
        # Expand by 2pt to ensure we cover the rounded corners
        cover = pymupdf.Rect(old_rect.x0-2, old_rect.y0-2, old_rect.x1+2, old_rect.y1+2)
        page.draw_rect(cover, color=None, fill=WHITE, width=0)
    
    # Step 2: draw new teal pills
    for (tx0, ty0, tx1, ty1) in new_pills[pn]:
        px0 = tx0 - PADDING_X
        py0 = ty0 - PADDING_Y
        px1 = tx1 + PADDING_X
        py1 = ty1 + PADDING_Y
        rect = pymupdf.Rect(px0, py0, px1, py1)
        page.draw_rect(rect, color=None, fill=TEAL, width=0)
        print(f"Page {pn}: new pill ({px0:.1f},{py0:.1f})-({px1:.1f},{py1:.1f})")

doc.saveIncr()
print("\nSaved with old pills covered and new pills drawn.")
