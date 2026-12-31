from docx import Document
from docx.shared import Pt,Inches,RGBColor
from docx.oxml import OxmlElement as E
from docx.oxml.ns import qn
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.enum.text import WD_ALIGN_PARAGRAPH as A
d=Document()
sec=d.sections[0];sec.page_width=Inches(8.5);sec.page_height=Inches(11)
sec.left_margin=sec.right_margin=sec.top_margin=sec.bottom_margin=Inches(1)
for name,size in [('Normal',12),('Title',19),('Heading 1',15),('Caption',10),('Footer',10),('Header',10)]:
 s=d.styles[name];s.font.name='Times New Roman';s.font.size=Pt(size);s.font.color.rgb=RGBColor.from_string('345B54' if size==10 else '141C1A');s.font.italic=False;s.font.bold=name in ['Title','Heading 1']
 ff=s.element.get_or_add_rPr().rFonts
 for a in list(ff.attrib):
  if 'theme' in a.lower():del ff.attrib[a]
 ff.set(qn('w:eastAsia'),'Microsoft YaHei')
 f=s.paragraph_format;f.space_after=Pt(6);f.line_spacing=1.13;f.space_before=Pt(10 if name=='Heading 1' else 0)
 for b in s.element.xpath('./w:pPr/w:pBdr'):b.getparent().remove(b)
d.core_properties.title='纸境 AR 新手使用手册'
d.core_properties.author='纸境 AR'
p=sec.header.paragraphs[0];p.text='纸境 AR     P7.8  使用手册'
p=sec.footer.paragraphs[0];p.alignment=A.CENTER;p.add_run('纸境 AR     ');q=E('w:fldSimple');q.set(qn('w:instr'),'PAGE');p._p.append(q)
def para(s,style='Normal'):
 p=d.add_paragraph(style=style)
 for i,v in enumerate(s.split('*')):
  r=p.add_run(v)
  if i%2:r.bold=True
 if style=='Caption':p.alignment=A.CENTER
 return p
def title(s):
 p=para(s,'Title')
def h(s):para(s,'Heading 1')
def br():d.add_page_break()
def pic(name,w,cap):
 p=d.add_paragraph();p.alignment=A.CENTER;p.paragraph_format.space_after=Pt(2)
 for i,f in enumerate(name.split()):
  if i:p.add_run('　　　　')
  shape=p.add_run().add_picture(f+'.png',width=Inches(w));shape._inline.docPr.set('descr',cap)
 para(cap,'Caption')
def table(rows,widths):
 t=d.add_table(rows=0,cols=len(widths));t.autofit=False
 for col,w in zip(t.columns,widths):col.width=Inches(w)
 for i,vals in enumerate(rows):
  rr=t.add_row()
  if not i:rr._tr.get_or_add_trPr().append(E('w:tblHeader'))
  for c,v,w in zip(rr.cells,vals,widths):
   c.width=Inches(w);pr=c._tc.get_or_add_tcPr()
   sh=E('w:shd');sh.set(qn('w:fill'),'D8EDE6' if not i else ('F2F7F6' if i%2 else 'F8FAFA'));pr.append(sh)
   p=c.paragraphs[0];p.paragraph_format.space_before=Pt(4);p.paragraph_format.space_after=Pt(4)
   r=p.add_run(v);r.font.size=Pt(11);r.bold=not i or not vals.index(v)
title('纸境 AR 新手使用手册')
para('用「小狗岛」做第一个作品。你会把一张图片和一个立体模型配在一起，发布后，别人用微信扫码，再把镜头对准图片，就能看到模型。')
h('1　用电脑登录创作台')
p=para('创作端网址　');url='https://ar.example.com/ar7/studio/'
link=E('w:hyperlink');link.set(qn('r:id'),p.part.relate_to(url,RT.HYPERLINK,is_external=True))
r=p.add_run(url);r.underline=True;r.font.color.rgb=RGBColor.from_string('006B58');link.append(r._r);p._p.append(link)
para('用管理员提供的账号和密码登录。只想扫码看作品的人可以直接看第 4 页。')
pic('studio',6.25,'创作台示例。左边选素材，中间看效果，右边调参数，右上角保存和发布。')
h('2　新建一个练习作品')
para('点顶部的*「＋ 新建作品」*，输入“小狗岛练习”，点*「创建作品」*。确认左上角显示新名字，中间出现空白画布。这样就能保留原来的小狗岛。')
pic('new',2.17,'给练习作品起一个容易认出的名字。')
br()
title('放入图片和模型，让小狗岛动起来')
h('3　把两份素材放进作品')
para('*素材库里已有小狗岛？* 点顶部「素材库」，找到小狗岛的识别图，点「使用」。再打开一次素材库，选择配套的模型。')
para('*第一次上传？* 在左侧「识别图」下点「替换图片」，选 JPG 或 PNG。等图片下方出现特征数量，再点「导入 GLB」，选择后缀为 .glb 的模型文件。')
para('中间能看到模型叠在图上，就可以继续。选细节丰富、明暗分明的图。单个文件不超过 60 MB，图片总像素不超过 1600 万。')
h('4　调大小和位置')
para('右侧「锚定方式」先选*「双模式」*。用尺子量印出来的识别图，宽 18 厘米就在「识别图实宽」填 *180*。只量图片本身，别把纸张白边算进去。')
para('小狗岛可以先把「模型宽度」填 *106*。切到「正视」，拖动模型到图中央，按住 Shift 再拖动可旋转。滚轮只缩放预览，作品里的大小要改「模型宽度」。')
h('5　给模型加动画')
para('向下滚动右侧设置，找到「动画轨道」。选一段动画，点「添加」。用小狗岛练习时，可以先选 dog_party_Float。')
pic('track',2.45,'示例设置。识别成功后，模型按正常速度持续播放。')
para('*触发*选「识别」会自动播放，选「点击」要轻点画面，选「锁定」要等桌面定位成功。*倍速*填 1 是正常速度。*次数*填 0 持续循环，填 1 只播一次。')
para('再添加一段不同的动画，设成相同触发方式，就能一起播。点「试播动画」看整体效果，也可以单独暂停、停止或重播某一段。最后点*「保存草稿」*。')
br()
title('先用手机试一遍，再发布给别人')
h('6　用预览码检查草稿')
para('先把识别图打印出来，或在另一块屏幕上打开原图。电脑点右上角*「手机预览」*，用微信扫一扫打开预览码。点「开始扫描」，允许使用相机和运动传感器。')
para('把镜头对准整张识别图，检查模型有没有放正、大小是否合适、动画能否播放。需要调整时，回电脑修改并点「保存草稿」，手机会同步，换素材时可能重新加载。')
pic('phone orbit',1.55,'左图是手机入口，右图是小狗岛的模拟回放。正式检查请用「开始扫描」。')
h('7　发布并下载固定二维码')
para('确认效果后，核对左上角作品名，点*「一键发布」*。看到「已发布」和版本号后，点*「下载二维码」*。用另一部手机扫一次下载的码，确认能打开，再交给印刷或分享。')
table([['怎么选','有效期和用途'],['手机预览码','供自己测试，30 分钟内有效。发布后预览结束。'],['固定二维码','给观众使用。同一作品重新发布或回滚，原码继续使用。']],[1.6,4.9])
h('以后怎么更新？')
para('从左上角选回原作品，修改、保存、预览后再发布。只保存草稿不会改变观众看到的版本。左侧「版本记录」可以查看固定二维码，或点「回滚」恢复旧版。')
br()
title('手机扫码看作品')
para('*先扫二维码打开网页，再对准识别图显示模型。* 如果两者印在同一张卡上，第二步要稍微后退，让整张卡进入镜头。无需安装专用 App。')
h('选哪种观察方式？')
table([['我想这样看','怎么操作'],['绕着模型看','选「固定原位」。图卡先放稳，拍全图片并留出周围背景，缓慢左右移动手机约 5 至 10 厘米。'],['把模型留在屏幕里','选「体感环视」。向上仰手机看顶部，左右转动看侧面。白墙、纯色桌面前更适合用这个模式。'],['手里没有图卡','点「手动 3D 查看」，直接拖动模型观察。']],[1.83,4.67])
para('创作者选「跟随纸张」时，需要一直拍着图卡。选「必须固定到桌面」时，要等定位成功才显示模型。只有「双模式」作品可以在两种观察方式之间切换。')
h('手机手势速查')
para('*放大或缩小*　双指张开或合拢。轻点屏幕上的百分比，恢复原始大小。')
para('*移动或旋转*　在体感环视中，双指一起向同一方向拖动可平移，单指拖动可旋转。点「归零」让模型回到中央并重设正面，点「重播」重新播放动画。')
h('遇到问题，先试这几步')
para('*扫码后没有模型*　点「开始扫描」，确认已允许相机权限。对准与作品配套的识别图，避开反光。想重新摆放时，点「取消」，再点「重扫」。')
para('*移开图卡后模型消失*　等顶部显示「三维定位」再移走图卡。若显示「弱纹理平面」，先保留图卡，让镜头拍到桌角、书本等静止物体。')
para('*镜头转回来仍找不到*　慢慢转回原来的角度，让原背景重新入镜。若提示「仅估计转向」，手机暂时无法判断平移距离。把图卡放回原位重扫，或切到体感环视。')
para('*观众看到旧版或提示过期*　请创作者确认修改后已发布，并从「查看固定二维码」重新取码。预览码只供临时测试。')
d.save('纸境AR新手使用手册.docx')

