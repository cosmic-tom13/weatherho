"""Bundle src/ into one self-contained index.html (fonts and images embedded).
Run: python3 build.py   (downloads the three Google Fonts on first run)"""
import base64, pathlib, re, urllib.request
root = pathlib.Path(__file__).parent; src = root / "src"; fonts = src / "assets/fonts.css"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"}
get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers=UA)).read()
b64 = lambda b: base64.b64encode(b).decode()
if not fonts.exists():
    css = get("https://fonts.googleapis.com/css2?family=Julius+Sans+One&family=Kaushan+Script&family=Roboto:wght@400;500;700&display=swap").decode()
    css = "\n".join(re.findall(r"/\* latin \*/\s*(@font-face \{.*?\})", css, re.S))
    fonts.write_text(re.sub(r"url\((https:[^)]+)\)", lambda m: f"url(data:font/woff2;base64,{b64(get(m[1]))})", css))
html = (src / "index.html").read_text().replace("/*FONTS*/", fonts.read_text())
embed = lambda m: f"data:image/jpeg;base64,{b64((src / m[0]).read_bytes())}"
(root / "index.html").write_text(re.sub(r"assets/[\w-]+\.jpg", embed, html))
print("Wrote", root / "index.html")
