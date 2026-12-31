// Copyright 2022 XRSLAM Authors. All rights reserved. Apache-2.0
// Modified from xrslam/src/xrslam/geometry/homography.cpp (4beb1a94).
// Port to flat arrays. Keep the four-point normalization and equation
// layout. Replace Eigen SVD with pivoting (h33=1), add consensus + refit.
#define N 256
#define abs(x) __builtin_fabs(x)
#define sqrt __builtin_sqrt
static double points[N][4],H[9];
static unsigned char chosen[N];
double *input(void){return points[0];}
double *output(void){return H;}
unsigned char *mask(void){return chosen;}
static void mul(double*a,double*b,double*c){
 for(int i=0;i<9;i++)c[i]=a[i/3*3]*b[i%3]+a[i/3*3+1]*b[i%3+3]+a[i/3*3+2]*b[i%3+6];
}
static int solve(int *ids,int n,double*h){
 double m[4]={0},s[2]={0},A[8][9]={0};
 for(int i=0;i<n;i++)for(int j=0;j<4;j++)m[j]+=points[ids[i]][j]/n;
 for(int i=0;i<n;i++)for(int j=0;j<2;j++){
  double *p=points[ids[i]]+2*j,x=p[0]-m[j*2],y=p[1]-m[j*2+1];
  s[j]+=sqrt(x*x+y*y);
 }
 for(int j=0;j<2;j++){if(s[j]<1e-5)return 0;s[j]=n/(4*sqrt(2.)*s[j]);}
 for(int i=0;i<n;i++){
  double*p=points[ids[i]],x=(p[0]-m[0])*s[0],y=(p[1]-m[1])*s[0];
  double u=(p[2]-m[2])*s[1],v=(p[3]-m[3])*s[1];
  double r[2][9]={{0,-x,x*v,0,-y,y*v,0,-1,v},{x,0,-x*u,y,0,-y*u,1,0,-u}};
  for(int k=0;k<2;k++)for(int a=0;a<8;a++)for(int b=0;b<9;b++)
    A[a][b]+=r[k][a]*r[k][b];
 }
 for(int i=0;i<8;i++){
  int t=i;
  for(int j=i+1;j<8;j++)if(abs(A[j][i])>abs(A[t][i]))t=j;
  if(abs(A[t][i])<1e-11)return 0;
  for(int j=i;j<9;j++){double d=A[i][j];A[i][j]=A[t][j];A[t][j]=d;}
  double d=A[i][i];for(int j=i;j<9;j++)A[i][j]/=d;
  for(int a=0;a<8;a++)if(a!=i){
   double k=A[a][i];for(int j=i;j<9;j++)A[a][j]-=k*A[i][j];
  }
 }
 double NH[9],Na[]={s[0],0,-s[0]*m[0],0,s[0],-s[0]*m[1],0,0,1},
 Nb[]={1/s[1],0,m[2],0,1/s[1],m[3],0,0,1},tmp[9];
 for(int i=0;i<8;i++)NH[i%3*3+i/3]=-A[i][8];
 NH[8]=1;mul(Nb,NH,tmp);mul(tmp,Na,h);return 1;
}
static int score(double*h,int n,double tol,int *idx){
 int k=0;
 for(int i=0;i<n;i++){
  double*p=points[i],x=p[0],y=p[1],w=h[6]*x+h[7]*y+h[8];
  double a=(h[0]*x+h[1]*y+h[2])/w-p[2],b=(h[3]*x+h[4]*y+h[5])/w-p[3];
  if((chosen[i]=a*a+b*b<tol*tol))idx[k++]=i;
 }
 return k;
}
int fit(int n,double tol){
 if(n<4||n>N)return 0;
 unsigned seed=1291;
 int best=0,ids[N],idx[N];
 for(int t=0;t<100;t++){
  double h[9];int sample[4];
  for(int j=0;j<4;j++){seed=1664525*seed+1013904223;sample[j]=(seed>>8)%n;}
  if(!solve(sample,4,h))continue;
  int k=score(h,n,tol,idx);
  if(k>best){best=k;for(int i=0;i<k;i++)ids[i]=idx[i];}
  if(best>n*.9)break;
 }
 if(best<8||!solve(ids,best,H))return 0;
 int k=score(H,n,tol,idx);
 if(k<8||!solve(idx,k,H))return 0;
 return score(H,n,tol,idx);
}
