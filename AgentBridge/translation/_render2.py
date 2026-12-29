import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")
# Render page 11 badge area at high res
pix = doc[10].get_pixmap(dpi=200, clip=pymupdf.Rect(40, 220, 540, 250))
pix.save(r"C:\Users\pierc\MCV\AgentBridge\translation\_p11_badge.png")
print(f"p11 badge: {pix.width}x{pix.height}")
# Render page 15 badge area
pix = doc[14].get_pixmap(dpi=200, clip=pymupdf.Rect(40, 338, 540, 368))
pix.save(r"C:\Users\pierc\MCV\AgentBridge\translation\_p15_badge.png")
print(f"p15 badge: {pix.width}x{pix.height}")
