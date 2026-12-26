// Volumetric cloud sea used to pre-render the six theme skies.
// Rendered offline by tools/skies/render.html; never shipped to visitors.
export const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform vec2 uOff; uniform float uSeed;
uniform vec3 uZenith,uMid,uHorizon,uLit,uShade,uDeep,uGlow;
uniform vec3 uSun;      // screen x (-1..1), elevation, glow strength
uniform float uStars; uniform float uWisps; uniform float uCover;
out vec4 frag;

float hash(vec3 p){p=fract(p*.3183099+.1+uSeed*.013);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float hash2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
const mat3 M=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
float fbm(vec3 p,int oct){float a=.5,s=0.;for(int i=0;i<oct;i++){s+=a*noise(p);p=M*p*2.03;a*=.5;}return s;}
float density(vec3 p,int oct){
  float hills=smoothstep(.22,.74,fbm(vec3(p.x*.21,uSeed,p.z*.15),3))*2.35;
  float puff=fbm(p*.78+vec3(uSeed*3.1,0.,uSeed),oct)*2.5;
  return clamp((hills+puff-2.0+uCover-p.y*1.02)*1.5,0.,1.);
}
void main(){
  vec2 px=gl_FragCoord.xy+uOff; vec2 uv=(px*2.-uRes)/uRes.y; vec2 n=px/uRes;
  vec3 ro=vec3(0.,2.15,0.); vec3 rd=normalize(vec3(uv.x*.62,uv.y*.62+.16,1.25));
  vec3 sun=normalize(vec3(uSun.x*.95,uSun.y,1.25));
  float el=clamp(rd.y*1.55,0.,1.);
  vec3 sky=mix(uHorizon,uMid,smoothstep(0.,.42,el)); sky=mix(sky,uZenith,smoothstep(.3,1.,el));
  float sd=max(dot(rd,sun),0.);
  float gl=(pow(sd,10.)*.38+pow(sd,60.)*.34)*uSun.z; sky=mix(sky,uGlow,clamp(gl,0.,.82));
  // high wisps
  float w=fbm(vec3(rd.x*3./(rd.y+.32),rd.y*9.,uSeed*2.)*vec3(1.,1.3,1.),6);
  w=smoothstep(.46,.86,w)*smoothstep(.02,.3,rd.y)*uWisps;
  sky=mix(sky,mix(uLit,uGlow,.25*pow(sd,6.)),w*.62);
  // stars
  if(uStars>0.){for(int k=0;k<2;k++){float sc=k==0?90.:210.;vec2 g=px/uRes.y*sc;vec2 c=floor(g);float h=hash2(c+uSeed*7.);
    if(h>(k==0?.982:.968)){vec2 o=vec2(hash2(c+3.1),hash2(c+8.7))*.6+.2;float r=length(fract(g)-o);
      float b=smoothstep(k==0?.16:.24,0.,r)*(.35+.65*hash2(c+1.7));sky+=mix(vec3(1.),uGlow,.45)*b*uStars*smoothstep(.02,.35,rd.y)*(1.-w)*(k==0?.9:.5);}}}
  vec3 col=vec3(0.);float acc=0.;float t=1.2+hash2(px)*.12;
  for(int i=0;i<150;i++){
    vec3 p=ro+rd*t; if(acc>.985||t>46.||(rd.y>0.&&p.y>3.8))break;
    if(p.y<3.2){float d=density(p,6);
      if(d>.01){float l=clamp((d-density(p+sun*.5+vec3(0.,.28,0.),4))*1.15,0.,1.);float l2=clamp((d-density(p+vec3(0.,.8,0.),3))*.9,0.,1.);
        float depth=clamp((p.y+1.6)/3.2,0.,1.);
        vec3 c=mix(mix(uDeep,uShade,depth),uLit,clamp(l*.85+l2*.35+depth*.12-.06,0.,1.));
        c=mix(c,uGlow,clamp(pow(sd,6.)*(l*.6+.12)*uSun.z,0.,.7));
        c=mix(c,sky,1.-exp(-.0019*t*t));
        float a=d*clamp(.16+t*.035,0.,.62);a*=1.-acc;col+=c*a;acc+=a;}}
    t+=max(.05,.026*t);
  }
  col=col+sky*(1.-acc);
  col+= (hash2(px+91.)-.5)/200.;
  frag=vec4(clamp(col,0.,1.),1.);
}`;
