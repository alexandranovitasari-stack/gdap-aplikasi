package id.gdap.woabsensi

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import io.livekit.android.renderer.TextureViewRenderer
import io.livekit.android.room.track.VideoTrack

/** Foreground-only video view, sharing the already-authorized native audio room. */
class RoomVideoActivity : Activity() {
    private val handler=Handler(Looper.getMainLooper())
    private var roomId=""
    private var tag=""
    private var resumed=false
    private var expanded=""
    private lateinit var list: LinearLayout
    private lateinit var camera: Button
    private lateinit var mic: Button
    private lateinit var state: TextView
    private data class Tile(val root: LinearLayout,val renderer: TextureViewRenderer,val track: VideoTrack,val label: TextView,val zoom: Button)
    private val tiles=mutableMapOf<String,Tile>()
    private fun dp(value: Int)=(value*resources.displayMetrics.density).toInt()
    private fun text(value: String,size: Float=16f)=TextView(this).apply { text=value;textSize=size;setTextColor(Color.rgb(232,243,252));setPadding(dp(8),dp(8),dp(8),dp(8)) }
    private fun button(value: String,action: ()->Unit)=WorkspaceTheme.action(this,value,false) { action() }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        roomId=intent.getStringExtra("roomId").orEmpty();tag=SessionStore(this).read()?.let { CallPush.sessionTag(it) }.orEmpty()
        if(!valid()){finish();return}
        val root=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL;setPadding(dp(12),dp(12),dp(12),dp(12));setBackgroundColor(Color.rgb(10,20,36)) }
        root.addView(text("Video ruang · "+VoiceRoomService.snapshotForSession(tag).optString("title"),21f))
        state=text("Kamera awalnya mati. Hanya peserta di kursi yang dapat menyalakannya.",14f);root.addView(state)
        val controls=LinearLayout(this).apply { orientation=LinearLayout.HORIZONTAL }
        camera=button("Aktifkan kamera") { if(!valid())return@button;if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)requestPermissions(arrayOf(Manifest.permission.CAMERA),41) else toggleCamera() }
        mic=button("Aktifkan mikrofon") { if(valid()){val snapshot=VoiceRoomService.snapshotForSession(tag);VoiceRoomService.setTalk(roomId,tag,snapshot.optBoolean("muted"))} }
        controls.addView(camera,LinearLayout.LayoutParams(0,dp(60),1f));controls.addView(mic,LinearLayout.LayoutParams(0,dp(60),1f));root.addView(controls)
        root.addView(button("Kembali ke chat ruang") { finish() })
        list=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL };val scroll=ScrollView(this);scroll.addView(list);root.addView(scroll,LinearLayout.LayoutParams(-1,0,1f));setContentView(root)
    }
    private fun valid(): Boolean { val current=SessionStore(this).read()?:return false;val snapshot=VoiceRoomService.snapshotForSession(tag);return tag.isNotEmpty()&&tag==CallPush.sessionTag(current)&&snapshot.optString("id")==roomId&&snapshot.optString("state")=="active" }
    private fun toggleCamera(){if(resumed&&valid())VoiceRoomService.camera(roomId,tag,!VoiceRoomService.snapshotForSession(tag).optBoolean("camera"))}
    override fun onRequestPermissionsResult(request: Int,permissions: Array<out String>,results: IntArray){super.onRequestPermissionsResult(request,permissions,results);if(request==41&&results.firstOrNull()==PackageManager.PERMISSION_GRANTED&&resumed&&valid())toggleCamera()}
    override fun onResume(){super.onResume();if(!valid()){finish();return};resumed=true;VoiceRoomService.videoVisible(roomId,tag,true);handler.post(tick)}
    override fun onPause(){resumed=false;handler.removeCallbacks(tick);VoiceRoomService.camera(roomId,tag,false);VoiceRoomService.setTalk(roomId,tag,false);VoiceRoomService.videoVisible(roomId,tag,false);clearTiles();super.onPause()}
    private fun clearTiles(){for(tile in tiles.values){tile.track.removeRenderer(tile.renderer);tile.renderer.release()};tiles.clear();if(::list.isInitialized)list.removeAllViews()}
    private val tick=object: Runnable { override fun run(){if(!resumed)return;if(!valid()){finish();return};render();handler.postDelayed(this,1000)} }
    private fun render(){
        val snapshot=VoiceRoomService.snapshotForSession(tag);camera.isEnabled=snapshot.optBoolean("canPublish");camera.text=if(snapshot.optBoolean("camera"))"Matikan kamera" else "Aktifkan kamera";mic.isEnabled=snapshot.optBoolean("canPublish");mic.text=if(snapshot.optBoolean("muted"))"Aktifkan mikrofon" else "Senyapkan mikrofon"
        val entries=VoiceRoomService.videoEntries(roomId,tag);val keys=entries.map { it.key }.toSet()
        for(key in tiles.keys.toList())if(key !in keys||entries.find { it.key==key }?.track!==tiles[key]?.track){val tile=tiles.remove(key)?:continue;tile.track.removeRenderer(tile.renderer);tile.renderer.release();list.removeView(tile.root);if(expanded==key)expanded=""}
        state.text=if(entries.isEmpty())"Belum ada kamera aktif. Kamera mati saat layar video ditinggalkan atau dikunci." else "Video hanya untuk peserta di kursi. Tekan Perbesar atau Perkecil pada video."
        for(entry in entries){
            if(!tiles.containsKey(entry.key)){
                val card=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL;setPadding(0,dp(8),0,dp(12)) };val label=text(entry.name);val renderer=TextureViewRenderer(this)
                if(!VoiceRoomService.initRenderer(roomId,tag,renderer)){renderer.release();continue}
                entry.track.addRenderer(renderer);renderer.setMirror(false);renderer.scaleX=-1f;card.addView(label);card.addView(renderer,LinearLayout.LayoutParams(-1,dp(210)))
                val zoom=button("Perbesar") { expanded=if(expanded==entry.key)"" else entry.key;render() };card.addView(zoom);tiles[entry.key]=Tile(card,renderer,entry.track,label,zoom);list.addView(card)
            }
            val tile=tiles[entry.key]?:continue;tile.label.text=entry.name;tile.root.visibility=if(expanded.isEmpty()||expanded==entry.key)View.VISIBLE else View.GONE;tile.renderer.layoutParams=LinearLayout.LayoutParams(-1,if(expanded==entry.key)(resources.displayMetrics.heightPixels*.62).toInt() else dp(210));tile.zoom.text=if(expanded==entry.key)"Perkecil" else "Perbesar"
        }
    }
}
