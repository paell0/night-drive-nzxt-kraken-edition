using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

// WASAPI shared render loopback. Only twelve quantized levels leave this process.
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Devices {}
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Enumerator {
    void Skip();
    void GetDefaultAudioEndpoint(int flow, int role, out Device device);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Device {
    void Activate(ref Guid iid, int context, IntPtr args, [MarshalAs(UnmanagedType.Interface)] out Client client);
}
[ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Client {
    void Initialize(int mode, int flags, long duration, long period, IntPtr fmt, IntPtr session);
    void Size(); void Latency(); void Padding(); void Supported();
    void GetMixFormat(out IntPtr fmt);
    void Period(); void Start(); void Stop(); void Reset(); void Handle();
    void GetService(ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out Capture capture);
}
[ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Capture {
    void GetBuffer(out IntPtr ptr, out int frames, out int flags, IntPtr device, IntPtr time);
    void ReleaseBuffer(int frames);
    void GetNextPacketSize(out int frames);
}
class Spectrum {
    const int N=2048;
    static readonly int[] hz={55,90,145,230,370,590,940,1500,2400,3800,6100,9800};
    static readonly double[] window=new double[N], coeff=new double[12], recent=new double[N];
    static int cursor;
    static void Levels() {
        int[] levels=new int[12];
        for(int k=0;k<12;k++) {
            double a=0,b=0,c=coeff[k];
            for(int i=0;i<N;i++) {
                double v=recent[(cursor+i)&(N-1)]*window[i]+c*a-b;
                b=a; a=v;
            }
            double power=Math.Max(0,a*a+b*b-c*a*b);
            levels[k]=(int)Math.Min(100,Math.Max(0,100+16*Math.Log10(1e-14+power/(N*N))));
        }
        Console.WriteLine(String.Join(",",levels));
    }
    [MTAThread] static int Main(string[] args) {
        try {
            var parent=Process.GetProcessById(int.Parse(args[0]));
            Device dev; ((Enumerator)new Devices()).GetDefaultAudioEndpoint(0,0,out dev);
            Client client; Guid id=typeof(Client).GUID;
            dev.Activate(ref id,23,IntPtr.Zero,out client);
            IntPtr fmt; client.GetMixFormat(out fmt);
            int rate=Marshal.ReadInt32(fmt,4), channels=Marshal.ReadInt16(fmt,2);
            int tag=Marshal.ReadInt16(fmt,0)&65535;
            if(tag==65534) tag=Marshal.ReadInt32(fmt,24);
            if(tag!=3 || Marshal.ReadInt16(fmt,14)!=32) return 2;
            client.Initialize(0,0x20000,2000000,0,fmt,IntPtr.Zero);
            Marshal.FreeCoTaskMem(fmt);
            Capture cap; id=typeof(Capture).GUID; client.GetService(ref id,out cap);
            for(int i=0;i<N;i++) window[i]=0.5-0.5*Math.Cos(2*Math.PI*i/N);
            for(int i=0;i<12;i++) coeff[i]=2*Math.Cos(2*Math.PI*hz[i]/rate);
            float[] data=new float[rate*channels];
            client.Start();
            while(!parent.HasExited) {
                Thread.Sleep(48);
                int count,flags,n=0; IntPtr ptr;
                cap.GetNextPacketSize(out count);
                while(count>0) {
                    cap.GetBuffer(out ptr,out count,out flags,IntPtr.Zero,IntPtr.Zero);
                    if((flags&2)==0) Marshal.Copy(ptr,data,0,count*channels);
                    for(int i=0;i<count;i++) {
                        int j=i*channels;
                        recent[cursor++ & (N-1)]=(flags&2)!=0 ? 0 : (data[j]+data[j+(channels>1?1:0)])*0.5;
                    }
                    n+=count;
                    cap.ReleaseBuffer(count);
                    cap.GetNextPacketSize(out count);
                }
                if(n==0) Array.Clear(recent,0,N);
                Levels();
            }
            client.Stop();
            return 0;
        } catch(Exception e) { Console.Error.WriteLine(e.Message); return 1; }
    }
}
