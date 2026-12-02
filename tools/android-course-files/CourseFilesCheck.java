package com.reactnativecommunity.webview;
import android.webkit.*; import java.io.*; import java.nio.file.*; import java.util.*;
public class CourseFilesCheck {
  static int fails=0;
  static void ok(boolean c,String w){System.out.println((c?"ok   ":"FAIL ")+w); if(!c)fails++;}
  static WebResourceResponse get(Client c, WebView v, String url, String method, String range){
    return c.shouldInterceptRequest(v, new WebResourceRequest(){
      public android.net.Uri getUrl(){return new android.net.Uri(url);} public String getMethod(){return method;}
      public Map<String,String> getRequestHeaders(){Map<String,String> m=new HashMap<>(); if(range!=null)m.put("Range",range); return m;}});
  }
  static String read(WebResourceResponse r) throws Exception { return new String(r.body.readAllBytes(),"UTF-8"); }
  public static void main(String[] a) throws Exception {
    Path files=Files.createTempDirectory("files");
    Files.createDirectories(files.resolve("courses/riverside/course/en"));
    Files.writeString(files.resolve("courses/riverside/index.html"),"<h1>hi</h1>");
    Files.writeString(files.resolve("courses/riverside/course/en/a b.json"),"{\"x\":1}");
    Files.writeString(files.resolve("courses/riverside/video.mp4"),"0123456789");
    Files.createDirectories(files.resolve("courses/other")); Files.writeString(files.resolve("courses/other/index.html"),"other");
    Files.createDirectories(files.resolve("courses/riverside-evil")); Files.writeString(files.resolve("courses/riverside-evil/x.txt"),"evil");
    Files.writeString(files.resolve("courses/index.json"),"[]");
    Files.createDirectories(files.resolve("records")); Files.writeString(files.resolve("records/other.json"),"secret");
    Files.createSymbolicLink(files.resolve("courses/riverside/link.json"), files.resolve("records/other.json"));
    android.content.Context ctx=new android.content.Context(); ctx.dir=files.toFile();
    WebView v=new WebView(); v.ctx=ctx; Client c=new Client();
    String o="https://riverside.course.invalid";
    WebResourceResponse r=get(c,v,o+"/index.html","GET",null);
    ok(r.code==200 && read(r).equals("<h1>hi</h1>") && r.mime.equals("text/html") && "UTF-8".equals(r.enc),"serves the launch page as html");
    r=get(c,v,o+"/course/en/a%20b.json","GET",null);
    ok(r.code==200 && read(r).contains("\"x\"") && r.mime.equals("application/json"),"serves percent-encoded paths");
    ok(get(c,v,"https://example.com/x","GET",null)==null,"leaves other hosts alone");
    ok(get(c,v,o+"/../records/other.json","GET",null).code==404,"refuses ../ to records");
    ok(get(c,v,o+"/%2e%2e/%2e%2e/records/other.json","GET",null).code==404,"refuses encoded ../");
    ok(get(c,v,o+"/..%2Fother/index.html","GET",null).code==404,"refuses encoded ../ into another course");
    ok(get(c,v,o+"/../riverside-evil/x.txt","GET",null).code==404,"refuses a sibling folder sharing the prefix");
    ok(get(c,v,o+"/link.json","GET",null).code==404,"refuses a link pointing outside the course");
    ok(get(c,v,"https://course.invalid/index.json","GET",null).code==404,"bare course.invalid host is refused, not fetched");
    ok(get(c,v,"https://records.course.invalid/other.json","GET",null).code==404,"a course id can't reach records");
    ok(get(c,v,"https://a.b.course.invalid/index.html","GET",null).code==404,"nested host refused");
    ok(get(c,v,"http://riverside.course.invalid/index.html","GET",null).code==403,"http refused");
    ok(get(c,v,o+"/index.html","POST",null).code==403,"POST refused");
    ok(get(c,v,o+"/course","GET",null).code==404,"a folder is not served");
    ok(get(c,v,o+"/","GET",null).code==404,"the root is not served");
    r=get(c,v,o+"/video.mp4","GET","bytes=2-5");
    ok(r.code==206 && read(r).equals("2345") && r.headers.get("Content-Range").equals("bytes 2-5/10") && r.headers.get("Content-Length").equals("4"),"range request");
    r=get(c,v,o+"/video.mp4","GET","bytes=7-");
    ok(r.code==206 && read(r).equals("789"),"open-ended range");
    r=get(c,v,o+"/video.mp4","GET","bytes=-3");
    ok(r.code==206 && read(r).equals("789"),"suffix range");
    r=get(c,v,o+"/video.mp4","GET","bytes=0-99");
    ok(r.code==206 && read(r).equals("0123456789") && r.headers.get("Content-Range").equals("bytes 0-9/10"),"range past end is clamped");
    ok(get(c,v,o+"/video.mp4","GET","bytes=20-").code==416,"unsatisfiable range");
    r=get(c,v,o+"/video.mp4","GET",null); ok(r.code==200 && r.mime.equals("video/mp4") && r.enc==null && read(r).length()==10,"whole video");
    r=get(c,v,o+"/index.html","HEAD",null); ok(r.code==200 && read(r).isEmpty() && r.headers.get("Content-Length").equals("11"),"HEAD");
    r=get(c,v,"https://RIVERSIDE.course.invalid/index.html","GET",null); ok(r.code==200,"host case-insensitive");
    System.out.println(fails==0?"ALL PASS":fails+" FAILED"); System.exit(fails);
  }
}
