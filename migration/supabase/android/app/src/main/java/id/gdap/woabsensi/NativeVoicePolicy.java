package id.gdap.woabsensi;
import java.net.URI;
final class NativeVoicePolicy {
 static String joinId(String target,String current,String endpoint,boolean mainFrame,boolean gesture,boolean visible,boolean loggedIn){
  if(!mainFrame||!gesture||!visible||!loggedIn||!WebNavigationPolicy.trusted(current,endpoint))return null;
  try{URI uri=URI.create(target);if(!"gdapmigration".equals(uri.getScheme())||!"voice".equals(uri.getHost())||!"/join".equals(uri.getPath())||uri.getPort()!=-1||uri.getUserInfo()!=null||uri.getFragment()!=null)return null;
   String query=uri.getRawQuery();if(query==null||!query.startsWith("call="))return null;String id=query.substring(5);return CallPushPolicy.validId(id)?id:null;
  }catch(Exception invalid){return null;}
 }
 static boolean controls(String target,String current,String endpoint,boolean mainFrame,boolean gesture,boolean visible,boolean loggedIn){return "gdapmigration://voice/controls".equals(target)&&mainFrame&&gesture&&visible&&loggedIn&&WebNavigationPolicy.trusted(current,endpoint);}
 static boolean healthy(String sessionTag,String currentTag,long sinceServer,long duration){return sessionTag!=null&&!sessionTag.isEmpty()&&sessionTag.equals(currentTag)&&sinceServer>=0&&sinceServer<=25000&&duration>=0&&duration<3600000;}
}
