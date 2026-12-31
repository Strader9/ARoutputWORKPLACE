import pypdfium2 as pdf
from pypdf import PdfReader
f="纸境AR新手使用手册.pdf"
p=pdf.PdfDocument(f)
print("pages",len(p))
for i,page in enumerate(p):
 page.render(scale=1).to_pil().save("page%d.png"%(i+1))
print([a.get_object().get('/A') for a in PdfReader(f).pages[0].get('/Annots',[])])
