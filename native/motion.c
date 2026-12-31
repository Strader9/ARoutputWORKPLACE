// Copyright 2022 XRSLAM Authors. All rights reserved. Apache-2.0
// Adapted from XRSLAM 4beb1a94 estimation/preintegrator.cpp increment()
// and geometry/lie_algebra.h expmap(). Fixed arrays, no covariance/Jacobians.
// Input: rad/s and gravity-removed linear acceleration in m/s^2.
// Output: delta q (xyzw), p, v in start-of-interval device frame.
static double d[10];
double *delta(void){return d;}
void reset_delta(void){for(int i=0;i<10;i++)d[i]=0;d[3]=1;}
void increment(double dt,double wx,double wy,double wz,double ax,double ay,double az){
 double x=d[0],y=d[1],z=d[2],w=d[3];
 double tx=2*(y*az-z*ay),ty=2*(z*ax-x*az),tz=2*(x*ay-y*ax);
 double a[]={ax+w*tx+y*tz-z*ty,ay+w*ty+z*tx-x*tz,az+w*tz+x*ty-y*tx};
 for(int i=0;i<3;i++){
   d[4+i]+=dt*d[7+i]+.5*dt*dt*a[i];
   d[7+i]+=dt*a[i];
 }
 // Bounded substeps in JS. Taylor expansion of sin(h)/h and cos(h).
 double u=wx*dt*.5,v=wy*dt*.5,r=wz*dt*.5,h=u*u+v*v+r*r;
 double s=1-h/6+h*h/120,c=1-h/2+h*h/24;
 d[0]=x*c+s*(w*u+y*r-z*v);
 d[1]=y*c+s*(w*v+z*u-x*r);
 d[2]=z*c+s*(w*r+x*v-y*u);
 d[3]=w*c-s*(x*u+y*v+z*r);
 double norm=__builtin_sqrt(d[0]*d[0]+d[1]*d[1]+d[2]*d[2]+d[3]*d[3]);
 for(int i=0;i<4;i++)d[i]/=norm;
}
