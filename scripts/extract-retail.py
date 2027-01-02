"""Optional research tool. Provide the four original NMRA PDFs in manifest order."""
from pathlib import Path
import json,re,sys,datetime,hashlib
import pdfplumber,pypdfium2 as pdfium
base=Path(sys.argv[1])
target=Path('catalogue')
sources=json.loads((target/'sources.json').read_text(encoding='utf8'))
if '--cached' not in sys.argv:
 for i in [1,2,0,3]:
  path=base/(str(i)+'.pdf')
  assert hashlib.sha256(path.read_bytes()).hexdigest()==sources[i]['sha256']
  raw=pdfium.PdfDocument(path)
  rows=[]
  with pdfplumber.open(path) as pdf:
   for j,p in enumerate(pdf.pages):
    if i in [0,3]:
     page=raw[j]
     t=page.get_textpage().get_text_bounded()
     page.close()
     if not re.search('glucose|glucometer|blood pressure|nebuliz|nebulis|thermometer|pulse oximeter|lancet|pregnancy|bandage|adhesive plaster|wheelchair|wheel chair|urine bag|surgical tape|dressing|condom|face mask|examination glove|sterile gauze|insulin syringe|arm sling|walking stick|hot water bag|breast pump' if i==0 else 'toothpaste|sunscreen|baby|mouthwash|sanitary|moisturi|shampoo|deodorant|sunblock|hand wash|body wash|lip balm|hand cream',t,re.I):continue
    for n,row in enumerate(p.extract_table() or []):
     rows.append([j+1,n+1]+[' '.join((s or '').split()) for s in row])
    p.close()
  print(i,len(rows),flush=True)
  json.dump(rows,open(base/(str(i)+'.json'),'w'))
# Restrict the extracts to short factual identifiers. Keep the original row locators for review.
devices='glucose|glucometer|blood pressure|nebuliz|nebulis|thermometer|pulse oximeter|lancet|pregnancy|bandage|adhesive plaster|wheelchair|wheel chair|urine bag|surgical tape|dressing|condom|face mask|examination glove|sterile gauze|insulin syringe|arm sling|walking stick|hot water bag|breast pump'
cosmetics='toothpaste|sunscreen|baby|mouthwash|sanitary|moisturi|shampoo|deodorant|sunblock|hand wash|body wash|lip balm|hand cream'
compat={'D-13754-PR':'Wellion Newton GDH-FAD','D-14726-PR':'Wellion Newton GDH-FAD','D-14834-PR':'Wellion Galileo Glu-Ket','D-10220-FR':'Medismart Sapphire','D-13062-FR':'One Touch Select Plus','D-13041-FR':'One Touch Ultra'}
output={}
reject=[]
for i in range(4):
 for row in json.load(open(base/(str(i)+'.json'))):
  p,n,*a=row
  src=sources[i]['id']
  attrs={'row':n}
  try:
   if i==0:
    if len(a)<6 or not re.search(devices,a[5],re.I):continue
    reg,man,_,period,_,label=a[:6]
    if not re.fullmatch(r'D-\d+-[A-Z]+',reg):raise ValueError('identifier')
    end=datetime.datetime.strptime(period.split(' To ')[-1],'%Y/%m/%d').date()
    if end<datetime.date(2027,1,2) or end.year>2032:raise ValueError('date')
    attrs.update(registration=reg,validTo=str(end),manufacturer=man.split(',')[0])
    if reg in compat: attrs.update(compatible=compat[reg])
    family='Medical devices'
    code='MD-'+reg
    cat='DEV'
   elif i<3:
    if not a[0].isdigit():continue
    label=a[2]
    reg=a[11]
    if not re.fullmatch('BP-\\d+-[A-Z]+',reg) or not label or label.lower() in ('nil','n/a','-'):raise ValueError('identifier')
    attrs.update(registration=reg,brand=label,form=a[3],manufacturer=a[5].split(',')[0],country=a[6],schedule='IIA' if i==1 else 'IIB',issued=a[7],term=a[10])
    family='Borderline products'
    cat='VIT' if 'vitamin' in a[1].lower() else 'SUP'
    code=reg
   else:
    label=a[0]
    if not re.search(cosmetics,label,re.I):continue
    end=datetime.datetime.strptime(a[5],'%d-%b-%y').date()
    if end<datetime.date(2027,1,2) or end.year>2032:raise ValueError('date')
    attrs.update(brand=a[1],manufacturer=a[2].split(',')[0],country=a[3],validTo=str(end))
    family='Cosmetics'
    cat='COS'
    code='COS-'+hashlib.sha256('|'.join(a[:3]).lower().encode()).hexdigest()[:16].upper()
   # Separate the destination shelf from NMRA register and classification.
   if i==0:
    if re.search(r'wheel ?chair|arm sling|walking stick|hot water bag',label,re.I):
     cat,family='EQP','Mobility and supports'
    elif re.search(r'breast pump',label,re.I):cat,family='BAB','Mother care'
    elif re.search(r'bandage|adhesive plaster|surgical tape|dressing|sterile gauze',label,re.I):
     cat,family='SUR','First aid'
    elif re.search(r'urine bag|examination glove|insulin syringe|surgical face mask',label,re.I):
     cat,family='CON','Clinic consumables'
    elif re.search(r'glucose|glucometer|blood pressure|thermometer|oximeter',label,re.I):family='Monitoring'
   elif i in (1,2):
    if re.search('tooth|mouthwash',attrs['form'],re.I) or label.startswith('Sensodent'):cat,family='PER','Oral care'
    elif attrs['form']=='Patch':cat,family='SUR','Patches'
    elif attrs['form'] in ('Gel','Cream') and 'Drinkable' not in label:cat,family='PER','Skin care'
   else:
    if re.search(r'\bbaby\b',label,re.I):cat,family='BAB','Baby care'
    elif re.search(r'toothpaste|mouthwash',label,re.I):cat,family='PER','Oral care'
    elif re.search(r'deodorant|hand wash|body wash|sanitary',label,re.I):cat,family='PER','Personal care'
    else:family='Skin and hair'
   if not 3<=len(label)<=170 or not attrs.get('manufacturer'):raise ValueError('incomplete')
   if code in output:
    output[code]['attrs']['conflict']=True
    raise ValueError('duplicate')
   output[code]=dict(code=code,category=cat,family=family,label=label,unit='Piece',source=src,page=p,attrs=attrs)
  except (ValueError,IndexError) as err:
   reject.append((src,p,n,str(err) if str(err) in ['duplicate','date','incomplete','identifier'] else 'format'))
(target/'nmra-2027-01.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in sorted(output.values(),key=lambda x:x['code'])),encoding='utf8',newline='\n')
(target/'excluded.csv').write_text('source,page,row,reason\n'+''.join(','.join(map(str,r))+'\n' for r in reject),newline='\n')
print(len(output),'candidates',len(reject),'excluded')
