import pymupdf

doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")

# Target: for each pill, find the drawing and replace its rect
# We'll modify the page's content stream by drawing new pills over the old ones

TEAL = (0.16, 0.48, 0.45)
PADDING_X = 5  # pt padding on each side
PADDING_Y = 2

# Page 11: two pills
# White text spans: "up to"+"25 employees" = (128.5,227.3)-(225.9,241.7)
#                  "up to"+"150 employees" = (402.1,227.3)-(505.4,241.7)
# Page 15: one pill
# White text: "Gender Equality" = (122.0,345.0)-(202.6,359.5)

fixes = {
    11: [
        # (text_x0, text_y0, text_x1, text_y1) for the white portion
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
        # Calculate new pill rect with padding
        px0 = tx0 - PADDING_X
        py0 = ty0 - PADDING_Y
        px1 = tx1 + PADDING_X
        py1 = ty1 + PADDING_Y
        w = px1 - px0
        h = py1 - py0
        
        # Draw a filled rounded rectangle (pill shape) over the old one
        # Use a high radius for the pill effect
        radius = h / 2.0
        
        # Draw white first to cover the old teal pill, then the new teal pill
        # Actually, just draw the new teal pill directly on top
        rect = pymupdf.Rect(px0, py0, px1, py1)
        shape = page.new_shape()
        shape.draw_rect(rect)
        shape.finish(color=None, fill=TEAL, radius=radius)
        shape.commit()
        
        print(f"Page {pn}: drew pill ({px0:.1f},{py0:.1f})-({px1:.1f},{py1:.1f}) w={w:.1f} h={h:.1f}")

doc.saveIncr()
print("\nSaved.")
