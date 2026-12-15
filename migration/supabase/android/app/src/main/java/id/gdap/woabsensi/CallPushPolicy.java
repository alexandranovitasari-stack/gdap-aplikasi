package id.gdap.woabsensi;

final class CallPushPolicy {
    static boolean validId(String id){return id!=null&&id.matches("(?i)[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}");}
    static boolean accept(String id,String event,String tag,String currentTag,long expires,long now,boolean loggedIn){
        return loggedIn&&validId(id)&&("ring".equals(event)||"clear".equals(event))&&tag!=null&&tag.matches("[a-f0-9]{64}")&&tag.equals(currentTag)&&expires>now&&expires<=now+150000;
    }
    static boolean mayOpen(String id,String tag,String currentTag,long expires,long now){return accept(id,"ring",tag,currentTag,expires,now,true);}
}
