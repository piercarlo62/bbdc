import pymupdf
doc = pymupdf.open()
page = doc.new_page()
r = pymupdf.Rect(10, 10, 100, 30)
# Try small radii
for rad in (0, 1, 2, 3, 4, 5):
    try:
        page.draw_rect(pymupdf.Rect(10, 10+rad*25, 100, 30+rad*25), color=None, fill=(0.16,0.48,0.45), radius=rad)
        print(f"radius={rad} OK")
    except Exception as e:
        print(f"radius={rad} FAILED: {e}")
# Try with float
try:
    page.draw_rect(pymupdf.Rect(10,200,100,220), color=None, fill=(0.16,0.48,0.45), radius=5.0)
    print("radius=5.0 OK")
except Exception as e:
    print(f"radius=5.0 FAILED: {e}")
# Check if it's an int vs float issue
try:
    page.draw_rect(pymupdf.Rect(10,250,100,270), color=None, fill=(0.16,0.48,0.45), radius=4)
    print("radius=4 (int) OK")
except Exception as e:
    print(f"radius=4 FAILED: {e}")
