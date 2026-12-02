package android.net;
public class Uri { java.net.URI u; public Uri(String s){ try{u=new java.net.URI(s);}catch(Exception e){throw new RuntimeException(e);} }
 public String getHost(){return u.getHost();} public String getScheme(){return u.getScheme();} public String getPath(){return u.getPath();} }