using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Reflection;
[assembly:AssemblyTitle("FrameDeck")]
[assembly:AssemblyProduct("FrameDeck")]
[assembly:AssemblyVersion("2.1.0.0")]
class Start {
 [STAThread] static void Main(){
   Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
   Application.ThreadException+=(s,e)=>Problem(e.Exception);
   try{
     var root=AppDomain.CurrentDomain.BaseDirectory;
     foreach(string file in new[]{"Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll","WebView2Loader.dll","Browser/FrameDeck.html","Browser/engine.js","Browser/reader.js","Browser/studio.js","Browser/exports.js"}){
       if(!File.Exists(Path.Combine(root,file))){MessageBox.Show("FrameDeck is missing "+file+". Right-click the downloaded ZIP, choose Extract All and open FrameDeck.exe in the extracted folder.","FrameDeck");return;}
     }
     StartUI();
   }catch(Exception e){Problem(e);}
 }
 [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
 static void StartUI(){Application.Run(new Studio());}
 internal static void Problem(Exception e){
   MessageBox.Show("FrameDeck could not complete that step.\r\n\r\n"+e.GetBaseException().Message+"\r\n\r\nCheck that you extracted the full folder and have Microsoft Edge WebView2 Runtime installed. You can also open Browser\\FrameDeck.html in Chrome.","FrameDeck",MessageBoxButtons.OK,MessageBoxIcon.Information);
 }
}
class Studio : Form {
 const string site="https://framedeck.example/FrameDeck.html";
 readonly string dataDir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"FrameDeck","Profile");
 readonly string home=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"Browser");
 readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=7100000,RecursionLimit=20};
 readonly WebView2 desk=new WebView2{Dock=DockStyle.Fill};
 WebView2 player;
 Panel stage=new Panel{Dock=DockStyle.Fill,Visible=false,BackColor=Color.White};
 Label status=new Label{Text="Opening YouTube…",ForeColor=Color.White,TextAlign=ContentAlignment.MiddleLeft,AutoEllipsis=true,Dock=DockStyle.Fill};
 Label loading=new Label{Text="Opening FrameDeck…",TextAlign=ContentAlignment.MiddleCenter,Dock=DockStyle.Fill};
 Timer watchdog=new Timer{Interval=1000};
 CoreWebView2Environment env;
 DateTime lastSignal;
 string id, config, lastZip, reader;
 int generation, received, expected;
 bool attached;
 public Studio(){
  Text="FrameDeck"; Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
  StartPosition=FormStartPosition.CenterScreen;
  Width=Math.Min(1100,Screen.PrimaryScreen.WorkingArea.Width);Height=Math.Min(840,Screen.PrimaryScreen.WorkingArea.Height);
  MinimumSize=new Size(600,500);BackColor=Color.White;Font=new Font("Segoe UI",11f);
  AutoScaleMode=AutoScaleMode.Dpi;
  var bar=new Panel{Dock=DockStyle.Top,Height=60,BackColor=Color.FromArgb(28,33,56),Padding=new Padding(18,9,14,9)};
  var stop=new Button{Text="Stop capture",Dock=DockStyle.Right,Width=145,FlatStyle=FlatStyle.Flat,BackColor=Color.White,ForeColor=Color.FromArgb(35,42,82)};
  stop.Click+=(s,e)=>Finish("cancel","Capture stopped.");
  bar.Controls.Add(status);bar.Controls.Add(stop);stage.Controls.Add(bar);
  Controls.Add(desk);Controls.Add(stage);Controls.Add(loading);loading.BringToFront();
  watchdog.Tick+=(s,e)=>{
    if(player!=null&&(DateTime.UtcNow-lastSignal).TotalSeconds>(attached?130:50))
      Finish("error",attached?"The player stopped responding. Check playback or try a different clip.":"YouTube did not load. Check your connection or try another public link.");
  };
  FormClosing+=(s,e)=>{watchdog.Stop();generation++;};
  Shown+=async(s,e)=>{try{await Initialize();}catch(Exception x){Start.Problem(x);Close();}};
 }
 static bool IsStudio(string s){return String.Equals(s,site,StringComparison.OrdinalIgnoreCase);}
 static bool IsYoutube(string s,bool consent=false){
  Uri u;
  return Uri.TryCreate(s,UriKind.Absolute,out u)&&u.Scheme=="https"&&u.IsDefaultPort&&u.UserInfo==""&&
    (u.Host=="www.youtube.com"||u.Host=="youtube.com"||(consent&&(u.Host=="consent.youtube.com"||u.Host=="consent.google.com")));
 }
 bool CorrectVideo(string s){
  if(!IsYoutube(s)||String.IsNullOrEmpty(id))return false;
  var u=new Uri(s);
  return (u.AbsolutePath=="/watch"&&Regex.IsMatch(u.Query,@"(?:^\?|&)v="+Regex.Escape(id)+"(?:&|$)"))||
    Regex.IsMatch(u.AbsolutePath,@"^/(shorts|live|embed|v)/"+Regex.Escape(id)+"/?$");
 }
 async Task Initialize(){
  Directory.CreateDirectory(dataDir);
  env=await CoreWebView2Environment.CreateAsync(null,dataDir);
  await desk.EnsureCoreWebView2Async(env);
  var core=desk.CoreWebView2;
  core.Settings.AreHostObjectsAllowed=false;core.Settings.IsWebMessageEnabled=true;
  core.SetVirtualHostNameToFolderMapping("framedeck.example",home,CoreWebView2HostResourceAccessKind.Deny);
  core.NavigationStarting+=(s,e)=>{if(!IsStudio(e.Uri))e.Cancel=true;};
  core.NewWindowRequested+=(s,e)=>e.Handled=true;
  core.NavigationCompleted+=(s,e)=>{
    loading.Visible=false;
    if(!e.IsSuccess)MessageBox.Show("Cannot open the FrameDeck interface. Extract the full ZIP again. "+e.WebErrorStatus,"FrameDeck");
    desk.Focus();
  };
  core.WebMessageReceived+=async(s,e)=>{
    if(!IsStudio(e.Source)||!IsStudio(core.Source))return;
    try{
      var msg=json.DeserializeObject(e.WebMessageAsJson) as Dictionary<string,object>;
      if(msg==null||!msg.ContainsKey("type"))return;
      switch(msg["type"] as string){
       case "start":
        if(player!=null)return;
        var key=msg["id"] as string;
        if(key==null||!Regex.IsMatch(key,@"\A[A-Za-z0-9_-]{11}\z"))throw new Exception("Paste a complete YouTube video link.");
        id=key;config=json.Serialize(new {type="start",id=id,opt=msg["opt"]});
        await BeginCapture();break;
       case "stop":Finish("cancel","Capture stopped.");break;
       case "show":
        if(!String.IsNullOrEmpty(lastZip)&&File.Exists(lastZip)){
          Process.Start(new ProcessStartInfo("explorer.exe","/select,\""+lastZip+"\""){UseShellExecute=false});
        }else Send(new {type="download",state="missing"});
        break;
      }
    }catch(Exception x){Finish("error",x.GetBaseException().Message);}
  };
  core.DownloadStarting+=async(s,e)=>{
   var op=e.DownloadOperation;
   if(!IsStudio(core.Source)||!(op.Uri.StartsWith("blob:https://framedeck.example/")||op.Uri.StartsWith("data:image/jpeg;"))){e.Cancel=true;return;}
   if(!String.Equals(Path.GetExtension(e.ResultFilePath),".zip",StringComparison.OrdinalIgnoreCase))return;
   e.Handled=true;
   // Leave WebView2's event callback before opening a modal WinForms dialog.
   using(e.GetDeferral()){
    await Task.Yield();
    try{
     if(IsDisposed||Disposing||!IsStudio(core.Source)){e.Cancel=true;return;}
     Send(new {type="download",state="choosing"});
     using(var picker=new SaveFileDialog()){
      picker.Title="Save screenshot ZIP";
      picker.DefaultExt="zip";
      picker.Filter="ZIP archive (*.zip)|*.zip";
      picker.FileName=Path.GetFileName(e.ResultFilePath);
      picker.AddExtension=true;
      picker.CheckPathExists=true;
      picker.RestoreDirectory=true;
      picker.OverwritePrompt=true;
      picker.ValidateNames=true;
      string folder=String.IsNullOrEmpty(lastZip)?Path.GetDirectoryName(e.ResultFilePath):Path.GetDirectoryName(lastZip);
      if(Directory.Exists(folder))picker.InitialDirectory=folder;
      picker.FileOk+=(dialog,args)=>{
       if(!String.Equals(Path.GetExtension(picker.FileName),".zip",StringComparison.OrdinalIgnoreCase)){
        args.Cancel=true;
        MessageBox.Show(this,"Use a file name ending in .zip.","Save screenshot ZIP",MessageBoxButtons.OK,MessageBoxIcon.Information);
       }
      };
      if(picker.ShowDialog(this)!=DialogResult.OK){
       e.Cancel=true;
       Send(new{type="download",state="canceled"});
       return;
      }
      e.ResultFilePath=picker.FileName;
     }
     op.StateChanged+=(sender,args)=>{
      if(IsDisposed||Disposing)return;
      if(op.State==CoreWebView2DownloadState.Completed){
       lastZip=op.ResultFilePath;
       Send(new{type="download",state="completed",path=lastZip});
      }else if(op.State==CoreWebView2DownloadState.Interrupted){
       Send(new{type="download",state="failed",reason=op.InterruptReason.ToString()});
      }
     };
     Send(new{type="download",state="writing"});
    }catch(Exception ex){
     e.Cancel=true;
     if(!IsDisposed&&!Disposing)Send(new{type="download",state="failed",reason=ex.GetBaseException().Message});
    }
   }
  };
  core.Navigate(site);
 }
 void Send(object data){
  if(!IsDisposed&&desk.CoreWebView2!=null&&IsStudio(desk.CoreWebView2.Source))
    desk.CoreWebView2.PostWebMessageAsJson(json.Serialize(data));
 }
 async Task BeginCapture(){
  int run=++generation;
  received=expected=0;attached=false;
  reader="(function(){window.__fdDesktop=true;\n"+File.ReadAllText(Path.Combine(home,"engine.js"))+"\n"+File.ReadAllText(Path.Combine(home,"reader.js"))+
    "\nwindow.FrameReader("+config+",function(m){window.chrome.webview.postMessage(m)},function(){return false},false).catch(function(e){window.chrome.webview.postMessage({type:'error',text:String(e.message||e)})});return 'started';})()";
  status.Text="Opening YouTube…";lastSignal=DateTime.UtcNow;watchdog.Start();
  var active=new WebView2{Dock=DockStyle.Fill};
  player=active;stage.Controls.Add(active);active.BringToFront();stage.Show();stage.BringToFront();
  await active.EnsureCoreWebView2Async(env);
  if(generation!=run||player!=active)return;
  var core=active.CoreWebView2;
  core.Settings.AreHostObjectsAllowed=false;core.Settings.IsWebMessageEnabled=true;
  core.NewWindowRequested+=(s,e)=>e.Handled=true;
  core.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
  core.DownloadStarting+=(s,e)=>e.Cancel=true;
  core.NavigationStarting+=(s,e)=>{
    if(generation!=run){e.Cancel=true;return;}
    if(!IsYoutube(e.Uri,true)){e.Cancel=true;status.Text="Use a video that plays without signing in. Select Stop to go back.";return;}
    if(received>0){e.Cancel=true;return;}
    attached=false;lastSignal=DateTime.UtcNow;
    if(!IsYoutube(e.Uri))status.Text="Complete the YouTube consent screen to continue.";
  };
  core.WebMessageReceived+=(s,e)=>{
   if(run!=generation||!attached||!CorrectVideo(e.Source)||!CorrectVideo(core.Source))return;
   try{
    string raw=e.WebMessageAsJson;
    if(raw.Length>6800000)throw new Exception("A frame is too large. Try a smaller video.");
    var msg=json.DeserializeObject(raw) as Dictionary<string,object>;
    if(msg==null||!msg.ContainsKey("type"))return;
    var type=msg["type"] as string;
    var text=msg.ContainsKey("text")?Convert.ToString(msg["text"]):"";
    switch(type){
     case "status":status.Text=text;break;
     case "title":break;
     case "plan":expected=Convert.ToInt32(msg["count"]);if(expected<1||expected>240)throw new Exception("Choose up to 240 frames.");break;
     case "frame":
      if(received>=expected)throw new Exception("Unexpected frame count.");
      status.Text="Capturing screenshot "+(++received)+" of "+expected+"…";break;
     case "done":Finish("done","");return;
     case "error":case "cancel":Finish(type,text);return;
     default:return;
    }
    lastSignal=DateTime.UtcNow;
    desk.CoreWebView2.PostWebMessageAsJson(raw);
   }catch(Exception x){Finish("error",x.GetBaseException().Message);}
  };
  core.ProcessFailed+=(s,e)=>{if(run==generation&&!IsDisposed&&e.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited)Finish("error","The YouTube player stopped. Please try again.");};
  core.DOMContentLoaded+=async(s,e)=>{await Attach(core,run);};
  core.NavigationCompleted+=async(s,e)=>{
   if(run!=generation)return;
   if(!e.IsSuccess&&e.WebErrorStatus!=CoreWebView2WebErrorStatus.OperationCanceled){
    Finish("error","YouTube could not load. "+e.WebErrorStatus);return;
   }
   await Attach(core,run);
  };
  core.Navigate("https://www.youtube.com/watch?v="+id);active.Focus();
 }
 async Task Attach(CoreWebView2 core,int run){
  if(generation!=run||attached||!CorrectVideo(core.Source))return;
  attached=true;lastSignal=DateTime.UtcNow;status.Text="Getting the player ready. Press Play if the video is paused.";
  try{
   string response=await core.ExecuteScriptAsync(reader);
   if(generation==run&&attached&&response!="\"started\"")Finish("error","The player did not start. Try a public video or use Browser/FrameDeck.html in Chrome.");
  }catch(Exception e){if(generation==run&&attached)Finish("error",e.GetBaseException().Message);}
 }
 void Finish(string type,string text){
  ++generation;watchdog.Stop();attached=false;
  var old=player;player=null;stage.Hide();desk.BringToFront();desk.Focus();
  if(old!=null){old.Hide();BeginInvoke(new Action(()=>{stage.Controls.Remove(old);old.Dispose();}));}
  Send(new{type=type,text=text});
 }
}
