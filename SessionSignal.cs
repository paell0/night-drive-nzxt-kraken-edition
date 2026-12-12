using System;
using System.Diagnostics;
using System.Windows.Forms;

// Invisible top-level message window. Never hold up or veto Windows shutdown.
sealed class SessionSignal : NativeWindow {
    protected override void WndProc(ref Message m) {
        long flags=m.LParam.ToInt64();
        if(m.Msg==0x11 && (flags & 0x80000001L)==0) {
            Console.WriteLine("shutdown");
            m.Result=new IntPtr(1);
            return;
        }
        if(m.Msg==0x16 && m.WParam==IntPtr.Zero) Console.WriteLine("cancel");
        base.WndProc(ref m);
    }
    [STAThread] static void Main(string[] args) {
        var owner=Process.GetProcessById(int.Parse(args[0]));
        var receiver=new SessionSignal();
        receiver.CreateHandle(new CreateParams { Caption="Kraken Elite Session",Style=0 });
        Console.WriteLine("ready");
        var timer=new Timer { Interval=1500 };
        timer.Tick+=delegate { if(owner.HasExited) Application.ExitThread(); };
        timer.Start();
        Application.Run();
        receiver.DestroyHandle();
    }
}
