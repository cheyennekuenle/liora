// The cloudscape behind My Universe: sculpted cumulus lit by a low sun, in two layers.
// uMode 0 paints the whole sky. uMode 1 paints only the near cloud bank, with transparency.
// Rendered offline by tools/skies/heaven.html; never shipped to visitors.
export const HEAVEN = `#version 300 es
precision highp float;
uniform vec2 uRes, uOff; uniform float uSeed, uStars, uMode;
uniform vec3 uZenith,uMid,uHorizon,uLit,uShade,uDeep,uGlow,uSun;
out vec4 frag;
float h1(vec3 p){p=fract(p*.3183099+.1+uSeed*.013);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
vec3 h3(vec3 p){return vec3(h1(p),h1(p+19.7),h1(p+47.3));}
float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(mix(h1(i),h1(i+vec3(1,0,0)),f.x),mix(h1(i+vec3(0,1,0)),h1(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h1(i+vec3(0,0,1)),h1(i+vec3(1,0,1)),f.x),mix(h1(i+vec3(0,1,1)),h1(i+vec3(1,1,1)),f.x),f.y),f.z);}
const mat3 M=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
float fbm(vec3 p,int o){float a=.5,s=0.;for(int i=0;i<o;i++){s+=a*noise(p);p=M*p*2.03;a*=.5;}return s;}
float puff(vec3 p){vec3 i=floor(p),f=fract(p);float d=1.;for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec3 g=vec3(x,y,z);vec3 r=g+h3(i+g)*.8+.1-f;d=min(d,dot(r,r));}return 1.-sqrt(d);}
// Height of the cloud tops: a low valley ahead, rising towers to either side.
float tops(vec2 q){
  float side=smoothstep(1.2,6.5,abs(q.x-.35*q.y*.2));
  float hills=noise(vec3(q.x*.34+uSeed,uSeed*2.,q.y*.27))*1.1+noise(vec3(q.x*.8,uSeed,q.y*.7))*.42;
  if(uMode>.5) return hills*.95-.42+side*.55;
  return hills*1.05-.75+side*(.55+2.3*pow(noise(vec3(q.x*.23+3.,uSeed*3.,q.y*.16)),1.6));
}
float density(vec3 p,int o){
  float base=tops(p.xz)-p.y; if(base<-1.1)return 0.;
  vec3 q=p*vec3(1.,1.12,1.)+uSeed;
  float b=puff(q*1.05)*.62+puff(q*2.3)*.3; if(o>1)b+=puff(q*4.9)*.15+fbm(q*7.,3)*.13;else b+=.13;
  return clamp((base+b*1.25-.92)*2.7,0.,1.);
}
void main(){
  vec2 px=gl_FragCoord.xy+uOff,uv=(px*2.-uRes)/uRes.y;
  bool bank=uMode>.5;
  vec3 ro=bank?vec3(0.,1.45,0.):vec3(0.,1.15,0.);
  vec3 rd=normalize(bank?vec3(uv.x*.42,uv.y*.42-.1,1.25):vec3(uv.x*.6,uv.y*.6+.3,1.25));
  vec3 sun=normalize(vec3(uSun.x*.8,uSun.y+.1,1.25)),key=normalize(vec3(uSun.x*.9,.62,.32));
  float sd=max(dot(rd,sun),0.),el=clamp(rd.y*1.35,0.,1.);
  vec3 sky=mix(uHorizon,uMid,smoothstep(0.,.34,el));sky=mix(sky,uZenith,smoothstep(.24,.86,el));
  float ray=noise(vec3(atan(rd.x-sun.x,rd.y-sun.y+.02)*7.,uSeed,1.));
  sky=mix(sky,uGlow,clamp((pow(sd,7.)*.34+pow(sd,40.)*.38+pow(sd,260.)*.4+pow(sd,5.)*smoothstep(.35,1.,ray)*(uStars>0.?.05:.2))*uSun.z,0.,.93));
  float w=fbm(vec3(rd.x*2.4/(rd.y+.3),rd.y*7.,uSeed*2.)+fbm(vec3(rd.xy*5.,uSeed),3)*.9,6);
  w=smoothstep(.44,.9,w)*smoothstep(.05,.4,rd.y);
  sky=mix(sky,mix(uLit,uGlow,.3*pow(sd,4.)),w*(uStars>0.?.16:.55));
  if(uStars>0.)for(int k=0;k<3;k++){float sc=k==0?46.:k==1?110.:230.;vec2 g=px/uRes.y*sc,c=floor(g);float h=h2(c+uSeed*7.+float(k)*13.);
    if(h>(k==0?.972:k==1?.95:.9)){vec2 o=vec2(h2(c+3.1),h2(c+8.7))*.6+.2;float r=length(fract(g)-o);
      float band=.55+.9*smoothstep(.55,.0,abs(uv.x*.55+uv.y*.8-.5));
      sky+=mix(vec3(.93,.9,1.),uGlow,h2(c+5.5))*smoothstep(k==0?.085:k==1?.15:.26,0.,r)*(.3+.7*h2(c+1.7))*uStars*band*smoothstep(.04,.4,rd.y)*(k==0?1.1:k==1?.75:.36);}}
  vec3 col=vec3(0.);float acc=0.,t=(bank?.7:2.2)+h2(px)*.05,far=bank?9.:34.;
  for(int i=0;i<340;i++){
    vec3 p=ro+rd*t;if(acc>.99||t>far||(rd.y>.0&&p.y>4.2))break;
    float d=density(p,2);
    if(d>.01){float od=0.;for(int j=1;j<=5;j++){float s=.13*float(j*j)*.62;od+=density(p+key*s,1)*s*.9;}
      float light=exp(-od*2.7),amb=clamp(.5+(p.y-tops(p.xz))*.42,0.,1.);
      vec3 c=mix(uDeep,uShade,clamp(amb*.9+light*.55,0.,1.));c=mix(c,uLit,clamp(light*1.12-.1+amb*.05,0.,1.));
      c=mix(c,uGlow,clamp((pow(sd,5.)*.75+.13)*light*uSun.z,0.,.85));
      if(!bank)c=mix(c,sky,1.-exp(-.0028*t*t));
      float a=1.-exp(-d*(bank?5.2:4.2)*max(.035,.022*t));if(bank)a*=smoothstep(far,far*.62,t);
      a*=1.-acc;col+=c*a;acc+=a;t+=max(.028,.012*t);}
    else t+=max(.04,.02*t);
  }
  if(bank){float e=smoothstep(1.,.86,px.y/uRes.y);frag=vec4(clamp(col,0.,1.)*e,clamp(acc,0.,1.)*e);return;}
  col+=sky*(1.-acc);col+=(h2(px+91.)-.5)/160.;frag=vec4(clamp(col,0.,1.),1.);
}`;
