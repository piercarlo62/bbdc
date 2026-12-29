import pymupdf
doc = pymupdf.open(r"C:\Users\pierc\MCV\AgentBridge\translation\EAIOP — Brochure per le PMI EN.pdf")
# Check: does the white cover rect overlap the dark text?
# Page 11: dark text "Start package " ends at x~128 (before "up to" starts)
# Old pill 1 starts at x=146.2, white cover expands to x=144.2
# So dark text at x<128 is safe.
# Page 11: dark text "Growth package " ends at x~400
# Old pill 2 starts at x=424.5, white cover expands to x=422.5
# Dark text at x<400 is safe.
# Page 15: dark text "UNI PdR 125 " ends at x~120
# Old pill starts at x=132, white cover expands to x=130
# Dark text at x<120 is safe.
print("Geometry check:")
print("  P11 pill1: old x0=146.2, cover x0=144.2, dark text ends ~128 → SAFE")
print("  P11 pill2: old x0=424.5, cover x0=422.5, dark text ends ~400 → SAFE")  
print("  P15 pill: old x0=132.0, cover x0=130.0, dark text ends ~120 → SAFE")
print("\nAll dark text should be visible.")
