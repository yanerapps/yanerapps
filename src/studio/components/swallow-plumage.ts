import { Color, DoubleSide, ShaderMaterial, Matrix3, Vector2, Vector3 } from 'three';

// Small brush marks are attached to the plumage, never to the screen. UV
// derivatives fade the finest barbs before they can alias on a moving wing.
const paint = /* glsl */ `
uniform vec3 back, belly, face, gloss, sheen, rib;
uniform vec3 lightDirection;
uniform float relief, unify;
varying vec3 vN, vEye, vP;
varying vec2 vUV, vPlume;
float hash(vec2 point) {
  vec3 p = fract(point.xyx * vec3(.1031,.1030,.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x+p.y)*p.z);
}
float grain(vec2 p){
  vec2 a=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  float n=mix(mix(hash(a),hash(a+vec2(1,0)),f.x),
    mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);
  return (n-.5)*(1.-smoothstep(.7,2.8,length(fwidth(p))));
}
float edge(float x) {
  float w=max(.0005,fwidth(x)*.68);
  return smoothstep(-w,w,x);
}
// The integral of smoothstep(a,b,x) from a: lets a pattern's density change along x without tearing.
float ramp(float a,float b,float x){
  float t=clamp((x-a)/(b-a),0.,1.);
  return (b-a)*(t*t*t-.5*t*t*t*t)+max(0.,x-b);
}
// One set of rules for every feather on the bird, when unify is on: the same shadow where one lies
// over the next, relief in proportion to its length, and the same strength of brush grain.
const float SEAM=.22, PROUD=.085, GRAIN=.6;
// A feather is a shingle: a steep face where it lies over the one behind, then a long slope to its tip.
float shingle(float lap){ return smoothstep(0.,.2,lap)*(1.-lap); }
// Tilts the normal by a height field, in body lengths, from its screen-space slope. No tangents needed.
vec3 emboss(vec3 n, float height) {
  vec3 dx=dFdx(-vEye), dy=dFdy(-vEye);
  vec3 r1=cross(dy,n), r2=cross(n,dx);
  float det=dot(dx,r1);
  height*=relief;
  return normalize(abs(det)*n-sign(det)*(dFdx(height)*r1+dFdy(height)*r2));
}
vec3 lit(vec3 c, vec3 n, float blue) {
  vec3 eye=normalize(vEye);
  float key=dot(n,lightDirection);
  float rim=pow(1.-clamp(dot(n,eye),0.,1.),3.);
  float shine=pow(max(0.,dot(n,normalize(lightDirection+eye))),8.);
  vec3 sky=mix(vec3(.49,.51,.6),vec3(1.12,1.07,1.),.5+.5*key);
  return c*sky+blue*(gloss*.46*shine+sheen*.22*rim)+vec3(.046,.055,.075)*rim;
}
`;
const vertexShader = /* glsl */ `
#include <skinning_pars_vertex>
#include <morphtarget_pars_vertex>
uniform mat3 gaze;
attribute vec2 plume;
uniform vec2 tailBend;
uniform float splay;
#ifdef TUFT
  attribute vec3 skin;
  uniform float fluff;
#endif
varying vec3 vN, vEye, vP;
varying vec2 vUV, vPlume;
void main(){
  vP=position;
  #ifdef TUFT
    // Painted as the surface it lies on, raised from it by the fluff amount.
    vP=skin;
  #endif
  vUV=uv;
  vPlume=plume;
  #include <morphinstance_vertex>
  #include <skinbase_vertex>
  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinnormal_vertex>
  vN=normalMatrix*objectNormal;
  #include <begin_vertex>
  // The primaries fan apart: each turns about its own root, the outer ones furthest. The roots follow
  // the attachment line in wingGeometry. Done before the fold, so a closing wing gathers them again.
  if (splay != 0. && abs(plume.x) < .5 && plume.y > 6.5) {
    float z=.45+.028*(plume.y-7.);
    vec2 root=vec2(.057+.068*sin(z*3.6)-.046*z*z-.084,z);
    float turn=splay*(plume.y-7.)/9.;
    vec2 d=transformed.xz-root;
    transformed.xz=root+vec2(d.x*cos(turn)+d.y*sin(turn),d.y*cos(turn)-d.x*sin(turn));
  }
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #ifdef TUFT
    transformed=skin+(position-skin)*fluff;
  #endif
  #ifdef TORSO
    // Blend through the neck to the same transform as the eyes and bill.
    vec3 joint=vec3(.265,.047,0.);
    float turn=smoothstep(.142,.339,position.x);
    transformed=mix(transformed,joint+gaze*(transformed-joint),turn);
    vN=normalMatrix*mix(normal,gaze*normal,turn);
  #endif
  // The long outer rectrices bend progressively beyond the short fan.
  // Propagate a small wave toward the tips and tilt their normals with it.
  if (plume.x > 3.5 && plume.x < 4.5 && plume.y > 4.5) {
    float freeLength = max(0., uv.y-.43);
    float phase = tailBend.x - 4.*freeLength;
    float flex = tailBend.y * sin(phase);
    transformed.y += freeLength*freeLength*flex;
    float slope = freeLength*(2.*flex - 4.*freeLength*tailBend.y*cos(phase));
    vN += normalMatrix * vec3(normal.y*slope,0.,0.);
  }
  #include <project_vertex>
  vEye=-mvPosition.xyz;
}
`;
const bodyShader =
  paint +
  /* glsl */ `
uniform float closed, raise;
void main(){
  vec3 n=normalize(vN);
  float x=vP.x;
  float up=cos(vUV.y*6.283185);
  float angle=abs(vUV.y-.5)*6.283185;
  // Staggered arcs break the bib and the flank into small contour feathers.
  vec2 p=vec2(x*19.,angle*4.3);
  // One size curve for the whole bird: about 32 feathers to a body length on the trunk, twice as
  // many toward the bill where they are smallest, and a few fewer over the rump.
  float size=.039;
  if(unify>.5){
    p.x=(32.*x+34.*ramp(.1,.36,x)+4.*ramp(.2,.42,-x))/1.35;
    size=1./(32.+34.*smoothstep(.1,.36,x)-4.*smoothstep(.2,.42,-x));
  }
  p.y+=.26*sin(x*6.+up);
  float stroke=grain(p*vec2(2.,14.));
  float mottle=grain(p*vec2(1.8,2.9));
  float fine=grain(p*vec2(5.,28.));
  float fleck=stroke*.48+mottle*.32+fine*.22;
  float ruffle=.008*stroke+.006*mottle;
  float scallop=pow(abs(fract(p.y+.16*sin(p.x*3.))-.5)*2.,2.);
  float quill=p.x-.19*scallop+mottle*.32;
  float fringe=grain(vec2(floor(quill),floor(p.y)));
  float strand=grain(vec2(p.x*1.6,p.y*6.+sin(p.x)*.85));
  float tips=(1.-smoothstep(.02,.2,fract(quill)))*(1.-smoothstep(.2,.85,fwidth(quill)));
  // A deep, curving collar separates rust on the throat from warm down.
  float breast=1.-edge(x-.218+.061*up+ruffle);
  // Below the line the wing hinges on, the flank is pale: the lifted wing uncovers cream, never indigo,
  // and nothing pale shows above a lowered wing. At rest the patch stops short of the leading edge,
  // inside the outline the folded wing covers.
  float lifted=1.-smoothstep(.3,.6,closed);
  float lifting=smoothstep(0.,.15,raise);
  float armpit=smoothstep(-.34-.08*lifting,-.26-.08*lifting,x)*(1.-smoothstep(mix(.06,.17,lifted),mix(.15,.21,lifted),x));
  // The edge of the patch swings up with the wing: whatever lies under the wing's plane, out from the
  // shoulder joint, is flank. It stops at the turn of the back, which stays indigo from above.
  // Toward the rump the body is narrower than the joint is wide, so the plane is taken from nearer the spine.
  float under=sin(raise)*(abs(vP.z)-.063*smoothstep(-.42,-.18,x))-cos(raise)*(vP.y-.06);
  float flank=max(.041+.075*x-vP.y,under-.1*(1.-lifting*smoothstep(.72,.5,up)));
  float side=max(edge(.08-up+.26*smoothstep(.16,.49,-x)+fleck*.19),armpit*edge(flank+fleck*.012));
  float cream=breast*side;
  float bib=edge(x-.332-.029*up+ruffle)*edge(-up-.21+fleck*.21);
  float blaze=edge(x-.448+.016*up+ruffle)*edge(up-.21+fleck*.09);
  float rust=max(bib,blaze);
  float mask=1.-edge(length((vP.xy-vec2(.417,.056))/vec2(.059,.031))-.94+.4*fleck);
  float mantle=smoothstep(.24,.85,up)*(1.-smoothstep(.2,.36,x));
  vec3 ink=back*mix(.44,1.18,mantle);
  ink+=gloss*mantle*(.135+.18*mottle);
  vec3 buff=mix(belly,vec3(.89,.62,.37),.12+.3*(1.-abs(up))+.12*mottle);
  vec3 c=mix(ink,buff,cream);
  c=mix(c,face*(.74+.11*up+.24*smoothstep(.33,.48,x)),rust);
  c=mix(c,vec3(.011,.007,.009),mask*.86);
  // Staggered scallops, with finer down toward the bill.
  vec2 tile=vec2(p.x*1.35,p.y*1.76);
  tile.x+=.5*mod(floor(tile.y),2.);
  float contour=tile.x-.26*pow(2.*abs(fract(tile.y)-.5),2.)+.11*stroke+.15*mottle;
  float scaleDetail=1.-smoothstep(.26,.95,fwidth(contour));
  float lap=fract(contour);
  float seam=(1.-smoothstep(.02,.19,lap))*scaleDetail;
  float vane=smoothstep(.2,.55,lap)*(1.-smoothstep(.6,1.,lap))*scaleDetail;
  float rise=shingle(lap);
  // The rump is slim: the same rows around it would be slivers. Pair them up, and blend into that.
  float slim=unify>.5?smoothstep(-.2,-.32,x):0.;
  if(slim>0.){
    vec2 wide=vec2(tile.x-.5*mod(floor(tile.y),2.),p.y*.88);
    wide.x+=.5*mod(floor(wide.y),2.);
    float broad=wide.x-.26*pow(2.*abs(fract(wide.y)-.5),2.)+.11*stroke+.15*mottle;
    float over=fract(broad), keep=1.-smoothstep(.26,.95,fwidth(broad));
    seam=mix(seam,(1.-smoothstep(.02,.19,over))*keep,slim);
    vane=mix(vane,smoothstep(.2,.55,over)*(1.-smoothstep(.6,1.,over))*keep,slim);
    rise=mix(rise,shingle(over),slim);
  }
  float down=grain(vec2(p.x*4.,p.y*9.+.34*sin(5.*p.x)));
  float grainy=unify>.5?GRAIN:1.;
  c*=1.+grainy*(fleck*.56+.35*strand+.39*down)+.135*fringe-.07*tips
    -(unify>.5?SEAM:mix(.32,.18,cream))*seam+.08*vane;
  float shoulder=exp(-16.*(x-.063)*(x-.063))*smoothstep(.06,.15,abs(vP.z));
  c*=1.-.37*shoulder*(1.-cream)*(1.-.7*mantle);
  // The contour feathers stand proud of each other; the down of the belly lies softer, and the
  // small feathers of the head lie close.
  float proud=unify>.5?PROUD*size*mix(1.,.75,cream):.0034*mix(1.,.55,cream)*(1.-.65*smoothstep(.2,.38,x));
  n=emboss(n,(proud*rise+.0009*down)*scaleDetail);
  gl_FragColor=vec4(lit(c,n,(1.-cream)*(1.-rust)*(.45+.55*mantle)),1.);
  #include <colorspace_fragment>
}
`;
const featherShader =
  paint +
  /* glsl */ `
uniform float wedgeReach, wedgeRoot, closed;
void main(){
  vec3 n=normalize(vN)*(gl_FrontFacing?1.:-1.);
  float layer=vPlume.x, id=vPlume.y;
  float u=vUV.x,t=vUV.y, a=abs(u);
  float seed=hash(vec2(id,layer))-.5;
  float tuft=t-.16*a+.035*u*u;
  float brush=grain(vec2(tuft*45.,u*1.7+id*2.));
  float barbs=grain(vec2(tuft*138.,u*3.+id*17.));
  float shaft=1.-smoothstep(.008,.045+fwidth(u),a);
  float edgeFade=smoothstep(.57,1.,a);
  float variation=1.+.23*seed+.29*brush+.31*barbs;
  float iridescence=0.;
  // Barbs give each vane a faint grain; the shaft stands a little proud of it.
  float height=.0007*brush+.0011*shaft;
  // The pale wing lining is the same warm down as the belly, with the same brush marks.
  vec2 p=vec2(vP.x*19.,vP.z*30.);
  float mottle=grain(p*vec2(1.8,2.9));
  float fleck=grain(p*vec2(2.,14.))*.48+mottle*.32+grain(p*vec2(5.,28.))*.22;
  vec2 row=vec2(p.x*1.35,p.y*1.76);
  row.x+=.5*mod(floor(row.y),2.);
  float overlap=row.x-.26*pow(2.*abs(fract(row.y)-.5),2.)+.15*mottle;
  float seam=(1.-smoothstep(.02,.19,fract(overlap)))*(1.-smoothstep(.26,.95,fwidth(overlap)));
  // The lining faces away from the key light. Lift it to the tone the belly gets from the same sky.
  vec3 lining=mix(belly,vec3(.89,.62,.37),.2+.12*mottle)*vec3(1.17,1.14,1.07)
    *(1.+(unify>.5?GRAIN:1.)*(fleck*.56+.35*grain(vec2(p.x*1.6,p.y*6.+sin(p.x)*.85))+.39*grain(vec2(p.x*4.,p.y*9.+.34*sin(5.*p.x))))
      -(unify>.5?SEAM:.18)*seam);
  float pale=0.;
  // An upper covert is one sheet of geometry, far larger than the feathers of the back beside it.
  // Paint it as tiers of feathers that grow from the leading edge to its tip: four abreast, then
  // two, then one. Tiers are counted in distance from the root, so their sizes agree from sheet to sheet.
  float tiers=unify>.5&&layer>.5&&layer<3.5?1.:0.;
  float across=.5, tierLap=0., tierSeed=0., abreast=1., tierSize=.04;
  if(tiers>0.){
    float rank=layer-1., q=id/(12.+2.*rank);
    float d=t*(.283-.058*rank)*(1.-.72*q*q);
    // Feather length starts at .04 and grows by .45 for each unit of distance: an even count in the log.
    // Offset from one sheet to the next, or the tiers would rule straight lines down the wing.
    float s=log(1.+11.25*d)/.45+.3*seed+.3*mottle;
    float k=floor(s), cu=0., bulge=0.;
    for(int pass=0;pass<2;pass++){
      abreast=k<.5?4.:k<1.5?2.:1.;
      cu=(u*.5+.5)*abreast+(abreast>1.5?.5*mod(k,2.):0.);
      across=fract(cu);
      // Each tip is rounded: it reaches furthest at its middle, over the tier behind.
      bulge=.26*(1.-pow(2.*abs(across-.5),2.));
      if(s-bulge>=k) break;
      k-=1.;
    }
    tierLap=clamp(s-bulge-k,0.,1.);
    tierSeed=hash(vec2(k*7.+floor(cu),id+layer*31.))-.5;
    tierSize=.04*exp(.45*max(k,0.));
    tiers=1.-smoothstep(.26,.95,fwidth(s));
    // Only the last, single feather keeps the sheet's own shaft.
    shaft*=step(abreast,1.5);
  }
  // The underside takes its folded colours only while the wing lies against the body, not all the way through the unfurl.
  float shut=smoothstep(.7,1.,closed);
  vec3 c;
  if(layer>4.5) {
    // The rolled front of the arm wraps from indigo to pale underwing.
    // Height above the chord line: only the face that is clearly underneath is pale, so the rims stay blue from above.
    float shoulder=smoothstep(-.022,.004,vP.y-.044*sin(vP.z*2.45)+.025*vP.z*vP.z-.075*vP.x);
    float inner=1.-smoothstep(.08,.5,vP.z);
    c=mix(lining*.9,back*(1.+.14*inner)+gloss*.11*inner,shoulder);
    c=mix(c,back*.55,smoothstep(.73,.91,vP.z));
    c=mix(c,back*(.73+.22*brush),mix(shut,closed,shoulder));
    iridescence=max(shoulder,closed);
    // Small overlapping contour feathers, the same scale as the mantle beside them.
    vec2 tile=vec2(vP.x*34.,vP.z*38.);
    tile.x+=.5*mod(floor(tile.y),2.);
    float contour=tile.x-.26*pow(2.*abs(fract(tile.y)-.5),2.);
    float lap=fract(contour), fine=(1.-smoothstep(.26,.95,fwidth(contour)))*mix(.35,1.,max(shoulder,closed));
    variation=1.+.33*grain(vP.xz*vec2(140.,48.))
      -(unify>.5?SEAM:.28)*(1.-smoothstep(.02,.19,lap))*fine+.08*smoothstep(.2,.55,lap)*(1.-smoothstep(.6,1.,lap))*fine;
    height=(unify>.5?PROUD*.029:.003)*shingle(lap)*fine;
  } else if(layer>3.5) {
    // One oval window on each inner web, so the fanned tail shows a row of separate spots.
    // Seen from either side, it lies on the web the neighbouring feather leaves uncovered.
    float web=gl_FrontFacing?.22:-.22;
    vec2 oval=vec2((u+web)/.66,(t-(.72-.032*id))/.1);
    if(id>4.5)oval=vec2((u+web*.8)/.7,(t-.321)/.045);
    // The central pair carries no window.
    float spot=(1.-edge(length(oval)-1.))*step(.5,id);
    c=mix(back*mix(.52,.33,a),belly*.96,spot);
    iridescence=.32;
  } else if(abs(layer)<.5) {
    float top=gl_FrontFacing?1.:0.;
    vec3 slate=mix(back*.39,rib*.48,.63);
    c=mix(slate,mix(back*.405,rib*.39,.47),top);
    c*=.81+.44*smoothstep(.36,.94,t);
    c+=gloss*(.019+.022*top)*(1.-a);
    iridescence=.25+.3*top;
  } else {
    float covert=abs(layer);
    float shadow=.66+.48*smoothstep(.34,.95,t);
    float white=1.-smoothstep(wedgeReach-.1,wedgeReach+.12,vP.z/1.35+
      max(0.,-vP.x)*wedgeRoot*2.);
    white*=1.-smoothstep(.178,.29,-vP.x);
    // Only the face turned down is pale. From above, an under covert that shows past the upper ones stays dark.
    pale=layer>0.||gl_FrontFacing?0.:white*(1.-shut);
    c=layer>0.?mix(back*.6,back*1.18,(covert-1.)*.43):back*.76;
    c=mix(c*shadow,lining*(.9+.1*shadow),pale);
    c=mix(c,back*(.41+.39*covert/3.)*shadow,layer<0.?shut:closed);
    iridescence=layer>0.?1.:.07;
  }
  if(layer<4.5){
    c*=1.-edgeFade*mix(unify>.5?SEAM:.31,.14,pale);
    c+=shaft*(1.-t*.51)*(.037+.13*c)*(1.-pale);
    c+=smoothstep(.935+.05*brush,1.,t)*.023;
    if(abs(layer)>.5 && abs(layer)<3.5) {
      float shoulder=1.-smoothstep(.18,.76,vP.z);
      vec3 contour=layer>0.?(back*1.12+gloss*.12)*(1.+.18*brush):lining;
      if(layer<0.&&gl_FrontFacing)contour=c;
      c=mix(c,contour,shoulder*(1.-smoothstep(.17,.34,-vP.x))*.78*(1.-(layer<0.?shut:closed)));
    }
  }
  if(tiers>0.){
    float seamT=1.-smoothstep(.02,.19,tierLap);
    float besideT=abreast>1.5?smoothstep(.4,.5,abs(across-.5)):0.;
    float quillT=abreast>1.5?1.-smoothstep(.0,.07,abs(across-.5)):0.;
    c*=1.+tiers*(-SEAM*seamT-.06*besideT+.12*(tierLap-.5)+.12*tierSeed);
    c+=tiers*quillT*(1.-tierLap*.5)*(.02+.07*c);
    height=mix(height,min(.006,PROUD*tierSize)*shingle(tierLap),tiers);
  }
  if (closed > 0. && abs(layer)<3.5) {
    float fringe=pow(max(0.,1.-a),3.)*.08;
    c+=closed*(1.-pale)*(fringe+.095*brush+.17*pow(t,8.))*gloss;
  }
  // The lining is laid in the same small shingles as the belly.
  height=mix(height,(unify>.5?PROUD*.039*.75:.0019)*shingle(fract(overlap))*(1.-smoothstep(.26,.95,fwidth(overlap))),pale);
  n=emboss(n,height);
  gl_FragColor=vec4(lit(c*mix(variation,1.+.1*seed,pale),n,iridescence),1.);
  #include <colorspace_fragment>
}
`;

export function plumage(lightDirection: { value: Vector3 }) {
  const colors = {
    back: { value: new Color() },
    belly: { value: new Color() },
    face: { value: new Color() },
    rib: { value: new Color() },
    gloss: { value: new Color() },
    sheen: { value: new Color() },
  };
  const tailBend = new Vector2();
  const gaze = new Matrix3();
  const closed = { value: 0 };
  const splay = { value: 0 };
  const raise = { value: 0 };
  const uniforms = {
    raise,
    tailBend: { value: tailBend },
    splay,
    ...colors,
    closed,
    gaze: { value: gaze },
    lightDirection,
    wedgeReach: { value: 0 },
    wedgeRoot: { value: 0 },
    relief: { value: 1 },
    fluff: { value: 1 },
    unify: { value: 1 },
  };
  return {
    tailBend,
    gaze,
    closed,
    splay,
    /** How far the wings are lifted above level, in radians. The flank's pale patch follows it. */
    raise,
    body: new ShaderMaterial({
      defines: { TORSO: 1 },
      uniforms,
      vertexShader,
      fragmentShader: bodyShader,
    }),
    /** The trunk's shader on raised feather tips; see tuftGeometry. */
    tufts: new ShaderMaterial({
      defines: { TORSO: 1, TUFT: 1 },
      uniforms,
      vertexShader,
      fragmentShader: bodyShader,
      side: DoubleSide,
    }),
    feathers: new ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader: featherShader,
      side: DoubleSide,
    }),
    update(
      css: (name: string) => string,
      wing: {
        wedgeReach: number;
        wedgeRoot: number;
        relief: number;
        fluff: number;
        unify: boolean;
      },
    ) {
      for (const [key, color] of Object.entries(colors)) color.value.set(css('--swallow-' + key));
      uniforms.wedgeReach.value = wing.wedgeReach;
      uniforms.wedgeRoot.value = wing.wedgeRoot;
      uniforms.relief.value = wing.relief;
      uniforms.fluff.value = wing.fluff;
      uniforms.unify.value = wing.unify ? 1 : 0;
    },
  };
}
