using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

// Only top-level music windows of a supported browser child of this Node player.
class MusicWindow {
    delegate bool Callback(IntPtr h,IntPtr arg);
    [DllImport("user32.dll")] static extern bool EnumWindows(Callback cb,IntPtr arg);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int mode);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder s,int size);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,int mode);
    [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr h,int cls,[Out] IntPtr[] info,int size,out int len);
    static int Parent(Process p){
        var info=new IntPtr[6]; int n;
        if(NtQueryInformationProcess(p.Handle,0,info,6*IntPtr.Size,out n)!=0)return -1;
        return info[5].ToInt32();
    }
    static int Main(string[] args){
        int pid;
        if(args.Length!=2 || !int.TryParse(args[0],out pid))return 2;
        var p=Process.GetProcessById(pid);
        int parent=Parent(p),caller=Parent(Process.GetCurrentProcess());
        string name=p.ProcessName.ToLowerInvariant();
        if(parent<=0||parent!=caller||(name!="brave"&&name!="chrome"&&name!="msedge"))return 3;
        bool show=args[1]=="show";
        if(!show && args[1]!="hide" && args[1]!="check")return 4;
        for(int t=0;t<40;t++){
            int found=0,visible=0;
            EnumWindows((h,arg)=>{
                int owner; GetWindowThreadProcessId(h,out owner);
                if(owner!=pid || GetWindow(h,4)!=IntPtr.Zero)return true;
                var cls=new StringBuilder(100); GetClassName(h,cls,100);
                if(cls.ToString()!="Chrome_WidgetWin_1")return true;
                found++;
                bool shown=IsWindowVisible(h);
                if(shown)visible++;
                if(args[1]!="check" && shown!=show)ShowWindowAsync(h,show?9:0);
                return true;
            },IntPtr.Zero);
            if(found>0 && (args[1]=="check" || (show?visible>0:visible==0))){
                Console.WriteLine(visible);return 0;
            }
            Thread.Sleep(40);
        }
        return 5;
    }
}
