import pymupdf
# Test: what radius values work?
doc = pymupdf.open()
page = doc.new_page()
r = pymupdf.Rect(10, 10, 100, 30)  # w=90, h=20
# Try radius = h/2 = 10
try:
    page.draw_rect(r, color=None, fill=(0.16,0.48,0.45), radius=10)
    print("radius=10 (h/2) OK")
except Exception as e:
    print(f"radius=10 failed: {e}")
# Try radius = 9
try:
    page.draw_rect(pymupdf.Rect(10,40,100,60), color=None, fill=(0.16,0.48,0.45), radius=9)
    print("radius=9 OK")
except Exception as e:
    print(f"radius=9 failed: {e}")
