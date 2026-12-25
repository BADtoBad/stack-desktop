// Original parametric sleeve designs for the Studio Sounds series.
import AppKit
let root = URL(fileURLWithPath: CommandLine.arguments[1])
let palettes = [
    [0x123ac1,0x79d6ff,0xf8f6dc], [0xed5328,0xffb22f,0x25150f],
    [0x1c1739,0xff7777,0xfbe6d6], [0x391f21,0xff742f,0xffe9b4],
    [0xeae6d9,0x375ee3,0x172965], [0x173130,0xe4e971,0xffffc9],
    [0x562ebe,0xff9fd2,0xf9efeb], [0xf7c9d9,0xfe583a,0x271738],
    [0xeddab6,0xdf5330,0x29201d], [0x19234b,0x4c83fa,0xf3feaa],
    [0xb9e9dc,0x147b81,0x102c3a], [0x0f3639,0x41ba9b,0xdbf6dd]
]
func ink(_ n: Int) -> NSColor {
    NSColor(srgbRed: CGFloat(n >> 16)/255, green: CGFloat((n>>8)&255)/255,
            blue: CGFloat(n&255)/255, alpha: 1)
}
for (n, title) in CommandLine.arguments.dropFirst(2).enumerated() {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 768, pixelsHigh: 768,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)!
    let ctx = NSGraphicsContext.current!.cgContext
    let colors = palettes[n].map(ink)
    let bg = colors[0], fg = colors[2], accent = colors[1]
    bg.setFill()
    ctx.fill(CGRect(x:0,y:0,width:768,height:768))
    func label(_ s:String,_ x:CGFloat,_ y:CGFloat,_ size:CGFloat,_ tracking:CGFloat) {
        let font = NSFont(name: size > 40 ? "HelveticaNeue-Bold" : "Menlo-Bold",size:size)!
        (s as NSString).draw(at:NSPoint(x:x,y:y),withAttributes:[.font:font,.foregroundColor:fg,.kern:tracking])
    }
    label("STUDIO SOUNDS",40,698,24,2)
    label(String(format:"SS / %02d", n+1),594,698,24,0)
    label(title,33,22,title.count > 9 ? 116 : 130,-6)
    ctx.saveGState()
    ctx.clip(to: CGRect(x:0,y:184,width:768,height:477))
    ctx.translateBy(x:384,y:422)
    func oval(_ x:CGFloat,_ y:CGFloat,_ w:CGFloat,_ h:CGFloat,_ c:NSColor) {
        c.setFill()
        ctx.fillEllipse(in:CGRect(x:x-w/2,y:y-h/2,width:w,height:h))
    }
    let tau = CGFloat.pi*2
    if [0,3,6,9].contains(n) {
        for j in 0..<48 {
            let t = CGFloat(j)/48
            ctx.saveGState()
            ctx.rotate(by:t*tau*(n == 6 ? 0.5 : 1))
            let c = accent.blended(withFraction:t,of:fg)!
            if n == 0 { oval(136,0,216,15,c) }
            if n == 3 { c.setFill();ctx.fill(CGRect(x:50,y:0,width:115+75*cos(t*tau*7),height:8)) }
            if n == 6 {
                c.setStroke()
                ctx.setLineWidth(3)
                ctx.strokeEllipse(in:CGRect(x:-312,y:-78,width:624,height:156))
            }
            if n == 9 { oval(165,0,96+90*cos(3*t*tau),18,c) }
            ctx.restoreGState()
        }
    } else if [1,4,7,10].contains(n) {
        ctx.rotate(by:n == 4 ? 0.26 : -0.31)
        for j in 0..<24 {
            let t = CGFloat(j)/24
            let x = t*740-350
            let y = 84*sin(t*tau*(n == 7 ? 2 : 1))
            let c = fg.blended(withFraction:0.5+0.49*cos(t*tau),of:accent)!
            if n == 1 { oval(x,y,30,320+130*cos(t*tau*2),c) }
            if n == 4 { oval(x,y,410,217,accent);oval(x+6,y,408,212,bg) }
            if n == 7 { c.setFill();ctx.fill(CGRect(x:x,y:y-155,width:23,height:330)) }
            if n == 10 { for l in -8...8 {
                let r = 15+13*sin(t*tau*2+CGFloat(l)*0.43)
                oval(x,CGFloat(l)*29,r,r,c)
            }}
        }
    } else {
        for j in 0..<42 {
            let t = CGFloat(j)/42
            let c = j%2 == 0 ? accent.blended(withFraction:t,of:fg)! : bg
            if n == 2 { oval(0,t*190-105,700*(1-t),438*(1-t),c) }
            if n == 5 { oval(-155+t*98,0,445*(1-t),445*(1-t),c);oval(155-t*98,0,445*(1-t),445*(1-t),c) }
            if n == 8 { ctx.rotate(by:0.042);c.setFill();let r = 256*(1-t);ctx.fill(CGRect(x:-r,y:-r,width:2*r,height:2*r)) }
            if n == 11 {
                c.setStroke();ctx.setLineWidth(9);ctx.beginPath()
                for k in -200...200 {
                    let x = CGFloat(k)*2
                    let point = CGPoint(x:x,y:sin(x*0.011+t*5)*97+t*490-242)
                    if k == -200 { ctx.move(to:point) } else { ctx.addLine(to:point) }
                }
                ctx.strokePath()
            }
        }
    }
    ctx.restoreGState()
    NSGraphicsContext.restoreGraphicsState()
    try bitmap.representation(using:.png,properties:[:])!.write(to:root.appendingPathComponent(title+"/cover.png"))
}
