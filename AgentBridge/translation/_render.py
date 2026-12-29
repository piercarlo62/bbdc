import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")
for pn in (11, 15):
    pix = doc[pn-1].get_pixmap(dpi=150, clip=pymupdf.Rect(30, 215, 560, 260) if pn==11 else pymupdf.Rect(30, 335, 560, 375))
    out = rf"C:\Users\pierc\MCV\AgentBridge\translation\_badge_p{pn}.png"
    pix.save(out)
    print(out, pix.width, pix.height)
