package id.gdap.woabsensi;

import android.content.Context;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.*;

/** Lightweight native presentation; no GPS, session or network decisions live here. */
final class WorkspaceTheme {
    static final int BACKGROUND=Color.rgb(11,20,37),SURFACE=Color.rgb(21,36,57),
        BORDER=Color.rgb(43,65,90),TEXT=Color.rgb(239,246,255),MUTED=Color.rgb(169,187,207),
        CYAN=Color.rgb(67,220,231),MAGENTA=Color.rgb(236,68,155),GREEN=Color.rgb(109,231,188),AMBER=Color.rgb(255,207,120);
    static int dp(Context c,float value){return Math.round(value*c.getResources().getDisplayMetrics().density);}
    static GradientDrawable shape(int color,int stroke,int radius,Context c){
        GradientDrawable drawable=new GradientDrawable();drawable.setColor(color);drawable.setCornerRadius(dp(c,radius));
        if(stroke!=0)drawable.setStroke(dp(c,1),stroke);return drawable;
    }
    static LinearLayout column(Context c){LinearLayout box=new LinearLayout(c);box.setOrientation(LinearLayout.VERTICAL);return box;}
    static TextView label(Context c,String value,int size,int color,boolean bold){
        TextView text=new TextView(c);text.setText(value);text.setTextSize(size);text.setTextColor(color);
        text.setFontFeatureSettings("kern");text.setIncludeFontPadding(false);
        if(bold)text.setTypeface(android.graphics.Typeface.create("sans-serif-medium",android.graphics.Typeface.NORMAL));
        return text;
    }
    static void add(LinearLayout parent,View view,int top){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(parent.getContext(),top);parent.addView(view,lp);
    }
    static Button action(Context c,String text,boolean primary,View.OnClickListener listener){
        Button button=new Button(c);button.setText(text);button.setAllCaps(false);button.setTextSize(15);
        button.setTextColor(primary?BACKGROUND:TEXT);button.setTypeface(android.graphics.Typeface.create("sans-serif-medium",android.graphics.Typeface.NORMAL));
        button.setMinHeight(dp(c,52));button.setMinimumHeight(dp(c,52));button.setPadding(dp(c,16),dp(c,12),dp(c,16),dp(c,12));
        button.setBackground(shape(primary?CYAN:SURFACE,primary?0:BORDER,14,c));
        button.setBackgroundTintList(null);button.setStateListAnimator(null);button.setOnClickListener(listener);return button;
    }
    static LinearLayout header(Context c,boolean scan,View.OnClickListener scanAction,View.OnClickListener diagAction,View.OnClickListener exitAction){
        LinearLayout header=new LinearLayout(c);header.setGravity(Gravity.CENTER_VERTICAL);header.setPadding(dp(c,12),dp(c,2),dp(c,8),dp(c,2));header.setBackgroundColor(SURFACE);
        ImageView logo=new ImageView(c);logo.setImageResource(R.drawable.logo_company);logo.setScaleType(ImageView.ScaleType.FIT_CENTER);logo.setContentDescription("Logo PT. Global Data Akses Persada");header.addView(logo,new LinearLayout.LayoutParams(dp(c,36),dp(c,36)));
        LinearLayout brand=column(c);brand.setPadding(dp(c,8),0,dp(c,6),0);
        TextView company=label(c,"PT. GLOBAL DATA AKSES PERSADA",11,TEXT,true);company.setSingleLine(true);company.setEllipsize(android.text.TextUtils.TruncateAt.END);company.setMinWidth(0);brand.addView(company);
        TextView tagline=label(c,"CONNECTED IN YOUR LIVE",9,MUTED,false);tagline.setLetterSpacing(.08f);tagline.setPadding(0,dp(c,3),0,0);tagline.setSingleLine(true);tagline.setEllipsize(android.text.TextUtils.TruncateAt.END);tagline.setMinWidth(0);brand.addView(tagline);
        header.addView(brand,new LinearLayout.LayoutParams(0,-2,1));
        if(scan){Button qr=toolbarAction(c,"Scan Web",CYAN,scanAction);qr.setContentDescription("Scan QR Login Web GDAP");header.addView(qr,new LinearLayout.LayoutParams(-2,dp(c,48)));}
        if(diagAction!=null){Button diag=toolbarAction(c,"Diagnostik",CYAN,diagAction);diag.setContentDescription("Diagnostik panggilan");header.addView(diag,new LinearLayout.LayoutParams(-2,dp(c,48)));}
        header.addView(toolbarAction(c,"Keluar",MAGENTA,exitAction),new LinearLayout.LayoutParams(-2,dp(c,48)));return header;
    }
    private static Button toolbarAction(Context c,String title,int color,View.OnClickListener listener){
        Button button=action(c,title,false,listener);button.setTextSize(11);button.setTextColor(color);button.setPadding(dp(c,6),0,dp(c,6),0);
        button.setMinWidth(dp(c,48));button.setMinimumWidth(dp(c,48));button.setMinHeight(dp(c,48));button.setMinimumHeight(dp(c,48));
        android.graphics.drawable.RippleDrawable ripple=new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(Color.rgb(43,65,90)),shape(Color.TRANSPARENT,0,10,c),shape(Color.WHITE,0,10,c));button.setBackground(ripple);return button;
    }
    static LinearLayout card(Context c){LinearLayout card=column(c);card.setPadding(dp(c,16),dp(c,16),dp(c,16),dp(c,16));card.setBackground(shape(SURFACE,BORDER,18,c));return card;}
    static TextView notice(Context c,String message){
        TextView text=label(c,message,13,CYAN,false);text.setPadding(dp(c,14),dp(c,12),dp(c,14),dp(c,12));text.setBackground(shape(Color.rgb(16,48,61),Color.rgb(34,88,103),12,c));text.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);return text;
    }
    static final class StatusRow {
        final LinearLayout view;final TextView detail,badge;
        StatusRow(Context c,String icon,String title){
            view=new LinearLayout(c);view.setGravity(Gravity.CENTER_VERTICAL);view.setPadding(0,dp(c,14),0,dp(c,14));
            view.addView(new Symbol(c,icon,CYAN),new LinearLayout.LayoutParams(dp(c,26),dp(c,32)));
            LinearLayout copy=column(c);copy.setPadding(dp(c,10),0,dp(c,8),0);copy.addView(label(c,title,14,TEXT,true));detail=label(c,"Memeriksa…",12,MUTED,false);detail.setPadding(0,dp(c,5),0,0);copy.addView(detail);view.addView(copy,new LinearLayout.LayoutParams(0,-2,1));
            badge=label(c,"Periksa",11,AMBER,true);badge.setPadding(dp(c,8),dp(c,6),dp(c,8),dp(c,6));view.addView(badge);
        }
        void update(boolean ready,String message){
            String value=ready?"✓ Siap":"! Periksa";
            if(!message.contentEquals(detail.getText()))detail.setText(message);
            if(!value.contentEquals(badge.getText())){badge.setText(value);badge.setTextColor(ready?GREEN:AMBER);badge.setBackground(shape(ready?Color.rgb(16,57,50):Color.rgb(62,47,28),0,8,view.getContext()));}
        }
    }
    static void divider(LinearLayout box){View line=new View(box.getContext());line.setBackgroundColor(BORDER);box.addView(line,new LinearLayout.LayoutParams(-1,dp(box.getContext(),1)));}
    static void loginSkin(android.webkit.WebView web){
        try(java.io.InputStream input=web.getContext().getAssets().open("mobile-login.css");java.io.ByteArrayOutputStream output=new java.io.ByteArrayOutputStream()){
            byte[] bytes=new byte[4096];int count;while((count=input.read(bytes))!=-1)output.write(bytes,0,count);
            String css=new String(output.toByteArray(),java.nio.charset.StandardCharsets.UTF_8);
            web.evaluateJavascript("(()=>{let s=document.getElementById('gdap-native-login-theme');if(!s){s=document.createElement('style');s.id='gdap-native-login-theme';document.head.appendChild(s);}s.textContent="+org.json.JSONObject.quote(css)+";})()",null);
        }catch(java.io.IOException unavailable){android.util.Log.w("GdapTheme","Local login theme unavailable");}
    }
    static Button setting(Context c,String title,View.OnClickListener action){return action(c,title+"  ›",false,action);}
    static final class Symbol extends View {
        private final String kind;private final int color;private final Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);
        Symbol(Context c,String kind,int color){super(c);this.kind=kind;this.color=color;setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);}
        @Override protected void onDraw(Canvas canvas){
            super.onDraw(canvas);float size=Math.min(getWidth(),getHeight()),left=(getWidth()-size)/2f,top=(getHeight()-size)/2f;
            canvas.save();canvas.translate(left,top);canvas.scale(size/48f,size/48f);p.setColor(color);p.setStrokeWidth(2.3f);p.setStrokeCap(Paint.Cap.ROUND);p.setStrokeJoin(Paint.Join.ROUND);p.setStyle(Paint.Style.STROKE);
            if("network".equals(kind)){
                canvas.drawLine(24,10,10,24,p);canvas.drawLine(24,10,38,24,p);canvas.drawLine(10,24,24,38,p);canvas.drawLine(38,24,24,38,p);canvas.drawLine(10,24,38,24,p);
                for(float[] n:new float[][]{{24,8},{8,24},{40,24},{24,40}}){p.setStyle(Paint.Style.FILL);canvas.drawCircle(n[0],n[1],4,p);} 
            }else if("shield".equals(kind)){
                Path path=new Path();path.moveTo(24,5);path.lineTo(40,12);path.lineTo(37,29);path.quadTo(34,38,24,44);path.quadTo(14,38,11,29);path.lineTo(8,12);path.close();canvas.drawPath(path,p);canvas.drawLine(17,24,22,29,p);canvas.drawLine(22,29,32,18,p);
            }else if("phone".equals(kind)){
                canvas.drawRoundRect(13,5,35,43,5,5,p);canvas.drawLine(21,36,27,36,p);
            }else{
                canvas.drawCircle(24,22,12,p);canvas.drawCircle(24,22,4,p);canvas.drawLine(24,4,24,9,p);canvas.drawLine(24,35,24,41,p);canvas.drawLine(6,22,11,22,p);canvas.drawLine(37,22,42,22,p);
            }
            canvas.restore();
        }
    }
}
