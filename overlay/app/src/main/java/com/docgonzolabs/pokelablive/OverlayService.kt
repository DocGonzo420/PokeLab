package com.docgonzolabs.pokelablive

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.Typeface
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.text.TextUtils
import android.util.DisplayMetrics
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.Locale
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Runs while the overlay is on. It copies the screen a few times a second,
 * reads the words inside the scan area on the phone (ML Kit, no internet),
 * matches them against the saved price file and shows the price card.
 */
class OverlayService : Service() {

    companion object {
        const val EXTRA_CODE = "code"
        const val EXTRA_DATA = "data"
        const val ACTION_STOP = "com.docgonzolabs.pokelablive.STOP"
        private const val CHANNEL = "overlay"
        private const val TAG = "PokeLabLive"
        @Volatile var running = false
            private set
    }

    private lateinit var wm: WindowManager
    private lateinit var prefs: Prefs
    private val main = Handler(Looper.getMainLooper())
    private lateinit var worker: HandlerThread
    private lateinit var wh: Handler

    private var projection: MediaProjection? = null
    private var display: VirtualDisplay? = null
    private var reader: ImageReader? = null
    // Latin letters for English, Japanese and Korean cards (their set codes and numbers are Latin);
    // the Chinese reader, which also reads Latin, for Simplified Chinese names.
    private var latinReader: TextRecognizer? = null
    private var chineseReader: TextRecognizer? = null
    private fun textReader(lang: String): TextRecognizer =
        if (lang == "cn") chineseReader ?: TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build()).also { chineseReader = it }
        else latinReader ?: TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).also { latinReader = it }

    private var screenW = 0
    private var screenH = 0

    // Windows
    private lateinit var box: BoxView
    private lateinit var boxLp: WindowManager.LayoutParams
    private lateinit var moveHandle: HandleView
    private lateinit var sizeHandle: HandleView
    private lateinit var moveLp: WindowManager.LayoutParams
    private lateinit var sizeLp: WindowManager.LayoutParams
    private lateinit var card: LinearLayout
    private lateinit var cardLp: WindowManager.LayoutParams
    private lateinit var tag: TextView
    private lateinit var title: TextView
    private lateinit var sub: TextView
    private lateinit var price: TextView
    private lateinit var priceLabel: TextView
    private lateinit var sources: TextView
    private lateinit var graded: TextView
    private lateinit var bid: TextView
    private lateinit var status: TextView
    private lateinit var more: LinearLayout
    private lateinit var pauseBtn: TextView
    private lateinit var adjustBtn: TextView
    private lateinit var langBtn: TextView
    private lateinit var setBtn: TextView
    private var lastLock: String? = null
    private var noticeUntil = 0L

    @Volatile private var boxRect = Rect()
    @Volatile private var cardRect = Rect()
    @Volatile private var paused = false
    private var adjusting = false
    private var expanded = false
    private var handlesShown = false

    // Matching state (worker thread)
    private var full: Bitmap? = null
    private var lastSig: IntArray? = null
    private var pending: Match? = null
    private var blackFrames = 0
    @Volatile private var lastReadMs = 0L

    // What the card shows (main thread)
    private var shown: Match? = null
    private var shownAt = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        wm = getSystemService(WINDOW_SERVICE) as WindowManager
        prefs = Prefs(this)
        worker = HandlerThread("scan").also { it.start() }
        wh = Handler(worker.looper)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { stopSelf(); return START_NOT_STICKY }
        if (running) return START_NOT_STICKY
        startInForeground()
        val code = intent?.getIntExtra(EXTRA_CODE, 0) ?: 0
        val data: Intent? = if (Build.VERSION.SDK_INT >= 33) intent?.getParcelableExtra(EXTRA_DATA, Intent::class.java)
            else @Suppress("DEPRECATION") intent?.getParcelableExtra(EXTRA_DATA)
        if (data == null) { stopSelf(); return START_NOT_STICKY }
        running = true
        measureScreen()
        buildWindows()
        try {
            startCapture(code, data)
        } catch (e: Exception) {
            Log.e(TAG, "capture failed", e)
            setStatus("Couldn't start screen capture: ${e.message}")
            return START_NOT_STICKY
        }
        wh.post { loadPrices() }
        wh.postDelayed(scanLoop, 500)
        main.postDelayed(ticker, 1000)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        main.removeCallbacksAndMessages(null)
        wh.removeCallbacksAndMessages(null)
        for (v in listOf<View?>(if (::box.isInitialized) box else null, if (::card.isInitialized) card else null,
            if (::moveHandle.isInitialized) moveHandle else null, if (::sizeHandle.isInitialized) sizeHandle else null)) {
            try { if (v?.isAttachedToWindow == true) wm.removeView(v) } catch (_: Exception) {}
        }
        try { display?.release() } catch (_: Exception) {}
        try { reader?.close() } catch (_: Exception) {}
        try { projection?.stop() } catch (_: Exception) {}
        try { latinReader?.close() } catch (_: Exception) {}
        try { chineseReader?.close() } catch (_: Exception) {}
        worker.quitSafely()
        super.onDestroy()
    }

    // ---------- Foreground notification ----------

    private fun startInForeground() {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Price overlay", NotificationManager.IMPORTANCE_LOW))
        }
        val stop = PendingIntent.getService(this, 1, Intent(this, OverlayService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val open = PendingIntent.getActivity(this, 2, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat)
            .setContentTitle("Poke Lab Live is reading prices")
            .setContentText("Tap Stop to turn the overlay off.")
            .setContentIntent(open)
            .addAction(Notification.Action.Builder(null, "Stop", stop).build())
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(7, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        else startForeground(7, n)
    }

    // ---------- Screen capture ----------

    private fun measureScreen() {
        if (Build.VERSION.SDK_INT >= 30) {
            val b = wm.currentWindowMetrics.bounds
            screenW = b.width(); screenH = b.height()
        } else {
            val m = DisplayMetrics()
            @Suppress("DEPRECATION") wm.defaultDisplay.getRealMetrics(m)
            screenW = m.widthPixels; screenH = m.heightPixels
        }
    }

    private fun startCapture(code: Int, data: Intent) {
        val mpm = getSystemService(MediaProjectionManager::class.java)
        val p = mpm.getMediaProjection(code, data) ?: throw IllegalStateException("no permission")
        projection = p
        p.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() { main.post { stopSelf() } }
        }, main)
        val r = ImageReader.newInstance(screenW, screenH, PixelFormat.RGBA_8888, 2)
        reader = r
        display = p.createVirtualDisplay("pokelablive", screenW, screenH, resources.displayMetrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, r.surface, null, wh)
    }

    private val scanLoop = object : Runnable {
        override fun run() {
            val start = SystemClock.uptimeMillis()
            try { scanOnce() } catch (t: Throwable) { Log.w(TAG, "scan", t) }
            val spent = SystemClock.uptimeMillis() - start
            wh.postDelayed(this, max(30L, prefs.scanIntervalMs - spent))
        }
    }

    private fun loadPrices() {
        setStatus("Loading prices…")
        var db = PriceDb.load(this)
        if (db == null || PriceDb.ageHours(this) > 20) {
            setStatus(if (db == null) "Downloading prices (first time)…" else "Updating prices…")
            val err = PriceDb.download(this)
            db = PriceDb.current
            if (err != null && db == null) { setStatus(err); return }
        }
        main.post { if (::setBtn.isInitialized) setBtn.text = "Set: " + Prefs.setLabel(prefs.setLock, PriceDb.current) }
        db?.let { setStatus("Ready · ${String.format(Locale.US, "%,d", it.products.size)} cards from ${it.builtAt.take(10)} · ${Prefs.langName(prefs.cardLang)}") }
    }

    private fun scanOnce() {
        if (paused || adjusting) return
        val db = PriceDb.current ?: return
        val r0 = reader ?: return
        val t0 = SystemClock.uptimeMillis()
        val img = r0.acquireLatestImage() ?: return
        val imgW = img.width
        val imgH = img.height
        val bmp = try {
            val plane = img.planes[0]
            val rowPx = plane.rowStride / plane.pixelStride
            var f = full
            if (f == null || f.width != rowPx || f.height != imgH) {
                f = Bitmap.createBitmap(rowPx, imgH, Bitmap.Config.ARGB_8888); full = f
            }
            plane.buffer.rewind()
            f.copyPixelsFromBuffer(plane.buffer)
            f
        } finally {
            img.close()
        }
        // The scan area, inside its outline.
        val inset = dp(5f)
        val r = Rect(boxRect)
        r.inset(inset, inset)
        if (!r.intersect(0, 0, imgW, imgH) || r.width() < 60 || r.height() < 40) return
        val crop = Bitmap.createBitmap(bmp, r.left, r.top, r.width(), r.height())

        // A black picture means the app on screen blocks capture.
        val sig = signature(crop)
        if (sig.all { it < 8 }) {
            blackFrames++
            if (blackFrames == 8) setStatus("The screen copy is black. This app may block screen capture, or the stream hasn't started.")
            return
        } else if (blackFrames >= 8) { blackFrames = 0; setStatus("Reading…") } else blackFrames = 0

        // Same picture as the last one read: nothing new to read.
        val prev = lastSig
        if (prev != null && pending == null && diff(prev, sig) < 3) return
        lastSig = sig

        // Small text reads better a little bigger.
        val scale = if (crop.width < 1000) min(2f, 1200f / crop.width) else 1f
        val input = if (scale > 1.05f) Bitmap.createScaledBitmap(crop, (crop.width * scale).toInt(), (crop.height * scale).toInt(), true) else crop
        val lang = prefs.readLang
        val setLock = prefs.setLock
        val result = Tasks.await(textReader(lang).process(InputImage.fromBitmap(input, 0)), 3, TimeUnit.SECONDS)

        // Leave out our own price card if it sits over the scan area.
        val own = Rect(cardRect).apply { offset(-r.left, -r.top) }
        val ownScaled = Rect((own.left * scale).toInt(), (own.top * scale).toInt(), (own.right * scale).toInt(), (own.bottom * scale).toInt())
        val lines = ArrayList<String>()
        for (b in result.textBlocks) for (l in b.lines) {
            val bb = l.boundingBox
            if (bb != null && cardRect.width() > 0 && Rect.intersects(bb, ownScaled)) continue
            lines.add(l.text)
        }
        if (lang != prefs.readLang || setLock != prefs.setLock) return  // switched while reading
        val m = Matcher.match(db, lines, lang, setLock)
        lastReadMs = SystemClock.uptimeMillis() - t0
        if (m == null) return
        val p = pending
        val confirmed = m.strong || (p != null && p.product.id == m.product.id && p.grade == m.grade)
        if (confirmed) {
            pending = null
            main.post { show(m) }
            if (m.kind == Kind.SLAB && !m.product.isChinese && prefs.priceChartingToken.isNotEmpty() && !PriceCharting.has(m.product)) {
                val token = prefs.priceChartingToken
                Thread {
                    PriceCharting.lookup(token, m.product)
                    main.post { if (shown?.product?.id == m.product.id) render() }
                }.start()
            }
        } else {
            pending = m
        }
    }

    private fun signature(b: Bitmap): IntArray {
        val s = Bitmap.createScaledBitmap(b, 8, 8, true)
        val out = IntArray(64)
        for (y in 0 until 8) for (x in 0 until 8) {
            val c = s.getPixel(x, y)
            out[y * 8 + x] = (Color.red(c) * 3 + Color.green(c) * 6 + Color.blue(c)) / 10
        }
        return out
    }

    private fun diff(a: IntArray, b: IntArray): Int {
        var t = 0
        for (i in a.indices) t += abs(a[i] - b[i])
        return t / a.size
    }

    // ---------- Windows ----------

    private fun overlayType() = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY

    private fun baseLp(w: Int, h: Int, touchable: Boolean): WindowManager.LayoutParams {
        var flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
        if (!touchable) flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        return WindowManager.LayoutParams(w, h, overlayType(), flags, PixelFormat.TRANSLUCENT).apply {
            gravity = Gravity.TOP or Gravity.START
            if (Build.VERSION.SDK_INT >= 28) layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
    }

    private fun buildWindows() {
        // Scan area outline. It lets every touch through to the stream, and it
        // stays below Android's 0.8 opacity limit so taps still reach the app under it.
        box = BoxView(this)
        boxLp = baseLp((prefs.boxWidth * screenW).toInt(), (prefs.boxHeight * screenH).toInt(), touchable = false).apply {
            x = (prefs.boxLeft * screenW).toInt(); y = (prefs.boxTop * screenH).toInt()
            alpha = 0.75f
        }
        wm.addView(box, boxLp)
        box.viewTreeObserver.addOnGlobalLayoutListener { updateBoxRect() }

        moveHandle = HandleView(this, resize = false)
        sizeHandle = HandleView(this, resize = true)
        val hs = dp(44f)
        moveLp = baseLp(hs, hs, touchable = true)
        sizeLp = baseLp(hs, hs, touchable = true)
        attachHandleDrag(moveHandle, resize = false)
        attachHandleDrag(sizeHandle, resize = true)

        buildCard()
    }

    private fun updateBoxRect() {
        val loc = IntArray(2)
        box.getLocationOnScreen(loc)
        boxRect = Rect(loc[0], loc[1], loc[0] + box.width, loc[1] + box.height)
    }

    private fun updateCardRect() {
        val loc = IntArray(2)
        card.getLocationOnScreen(loc)
        cardRect = Rect(loc[0], loc[1], loc[0] + card.width, loc[1] + card.height)
    }

    private fun placeHandles() {
        val hs = moveLp.width
        moveLp.x = boxLp.x - hs / 2; moveLp.y = boxLp.y - hs / 2
        sizeLp.x = boxLp.x + boxLp.width - hs / 2; sizeLp.y = boxLp.y + boxLp.height - hs / 2
        if (handlesShown) { wm.updateViewLayout(moveHandle, moveLp); wm.updateViewLayout(sizeHandle, sizeLp) }
    }

    private fun setAdjusting(on: Boolean) {
        adjusting = on
        box.state = if (on) BoxView.State.ADJUST else if (paused) BoxView.State.PAUSED else BoxView.State.IDLE
        adjustBtn.text = if (on) "Done" else "Move box"
        if (on && !handlesShown) {
            placeHandles()
            wm.addView(moveHandle, moveLp); wm.addView(sizeHandle, sizeLp); handlesShown = true
        } else if (!on && handlesShown) {
            wm.removeView(moveHandle); wm.removeView(sizeHandle); handlesShown = false
            prefs.boxLeft = boxLp.x / screenW.toFloat(); prefs.boxTop = boxLp.y / screenH.toFloat()
            prefs.boxWidth = boxLp.width / screenW.toFloat(); prefs.boxHeight = boxLp.height / screenH.toFloat()
            lastSig = null
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun attachHandleDrag(h: View, resize: Boolean) {
        var sx = 0f; var sy = 0f; var ox = 0; var oy = 0; var ow = 0; var oh = 0
        h.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { sx = e.rawX; sy = e.rawY; ox = boxLp.x; oy = boxLp.y; ow = boxLp.width; oh = boxLp.height }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (e.rawX - sx).toInt(); val dy = (e.rawY - sy).toInt()
                    if (resize) {
                        boxLp.width = max(dp(90f), min(screenW - boxLp.x, ow + dx))
                        boxLp.height = max(dp(70f), min(screenH - boxLp.y, oh + dy))
                    } else {
                        boxLp.x = (ox + dx).coerceIn(0, screenW - boxLp.width)
                        boxLp.y = (oy + dy).coerceIn(0, screenH - boxLp.height)
                    }
                    wm.updateViewLayout(box, boxLp)
                    placeHandles()
                }
            }
            true
        }
    }

    private fun text(size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        textSize = size
        setTextColor(color)
        if (bold) typeface = Typeface.DEFAULT_BOLD
        setShadowLayer(2f, 0f, 1f, 0x66000000)
    }

    private fun button(label: String, onClick: () -> Unit) = text(13f, Color.WHITE, true).apply {
        text = label
        gravity = Gravity.CENTER
        setPadding(dp(10f), dp(6f), dp(10f), dp(6f))
        background = rounded(0x33FFFFFF, dp(14f).toFloat())
        setOnClickListener { onClick() }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun buildCard() {
        card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12f), dp(10f), dp(12f), dp(10f))
            background = rounded(0xEE14181F.toInt(), dp(14f).toFloat(), dp(1f), 0x55FFCB05)
            minimumWidth = dp(230f)
        }
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        tag = text(10f, 0xFF14181F.toInt(), true).apply {
            setPadding(dp(6f), dp(1f), dp(6f), dp(1f))
            background = rounded(0xFFFFCB05.toInt(), dp(6f).toFloat())
            text = "LIVE"
        }
        title = text(15f, Color.WHITE, true).apply {
            maxLines = 1; ellipsize = TextUtils.TruncateAt.END
            setPadding(dp(8f), 0, 0, 0)
            text = "Point the box at the card"
        }
        head.addView(tag); head.addView(title, LinearLayout.LayoutParams(dp(220f), -2))
        sub = text(11.5f, 0xFFB8BEC8.toInt()).apply { maxLines = 2; ellipsize = TextUtils.TruncateAt.END; maxWidth = dp(260f) }
        price = text(28f, 0xFFFFCB05.toInt(), true)
        priceLabel = text(10.5f, 0xFFB8BEC8.toInt())
        sources = text(11.5f, 0xFFE6E8EC.toInt()).apply { maxWidth = dp(260f) }
        graded = text(11.5f, 0xFF7FB2FF.toInt()).apply { maxWidth = dp(260f) }
        bid = text(12.5f, 0xFF35D07F.toInt(), true)
        status = text(10f, 0xFF8A8F98.toInt()).apply { maxWidth = dp(260f) }
        more = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
        val controls = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(8f), 0, 0) }
        pauseBtn = button("Pause") { togglePause() }
        adjustBtn = button("Move box") { setAdjusting(!adjusting) }
        langBtn = button(Prefs.langLabel(prefs.readLang)) { nextLang() }
        setBtn = button("Set: " + Prefs.setLabel(prefs.setLock, PriceDb.current)) { SetPickerActivity.open(this) }
        val stopBtn = button("Stop") { stopSelf() }
        val gap = LinearLayout.LayoutParams(-2, -2).apply { marginEnd = dp(6f) }
        controls.addView(pauseBtn, gap); controls.addView(adjustBtn, LinearLayout.LayoutParams(gap))
        controls.addView(stopBtn)
        // Second row: which cards to read.
        val controls2 = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(6f), 0, 0) }
        controls2.addView(setBtn, LinearLayout.LayoutParams(gap)); controls2.addView(langBtn)
        styleSetBtn(prefs.setLock.isNotEmpty())
        lastLock = prefs.setLock

        card.addView(head)
        card.addView(sub)
        card.addView(price)
        card.addView(priceLabel)
        card.addView(graded)
        card.addView(sources)
        card.addView(bid)
        card.addView(more)
        card.addView(status)
        card.addView(controls)
        card.addView(controls2)
        price.visibility = View.GONE; priceLabel.visibility = View.GONE; graded.visibility = View.GONE; sources.visibility = View.GONE; bid.visibility = View.GONE
        sub.text = "Move the box over where the seller shows cards. Tap this card for other matches."

        cardLp = baseLp(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT, touchable = true).apply {
            x = prefs.cardX.coerceIn(0, max(0, screenW - dp(120f))); y = prefs.cardY.coerceIn(0, max(0, screenH - dp(120f)))
        }
        wm.addView(card, cardLp)
        card.viewTreeObserver.addOnGlobalLayoutListener { updateCardRect() }

        // Drag the card anywhere; a tap opens the other matches.
        val slop = ViewConfiguration.get(this).scaledTouchSlop
        var sx = 0f; var sy = 0f; var ox = 0; var oy = 0; var dragging = false
        card.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { sx = e.rawX; sy = e.rawY; ox = cardLp.x; oy = cardLp.y; dragging = false }
                MotionEvent.ACTION_MOVE -> {
                    val dx = e.rawX - sx; val dy = e.rawY - sy
                    if (!dragging && (abs(dx) > slop || abs(dy) > slop)) dragging = true
                    if (dragging) {
                        cardLp.x = (ox + dx.toInt()).coerceIn(0, max(0, screenW - card.width))
                        cardLp.y = (oy + dy.toInt()).coerceIn(0, max(0, screenH - card.height))
                        wm.updateViewLayout(card, cardLp)
                    }
                }
                MotionEvent.ACTION_UP -> {
                    if (dragging) { prefs.cardX = cardLp.x; prefs.cardY = cardLp.y }
                    else { expanded = !expanded; render() }
                }
            }
            true
        }
    }

    private fun togglePause() {
        paused = !paused
        pauseBtn.text = if (paused) "Resume" else "Pause"
        if (!adjusting) box.state = if (paused) BoxView.State.PAUSED else BoxView.State.IDLE
        lastSig = null
    }

    /** Auto → EN → JP → KR → CN → Auto. */
    private fun nextLang() {
        if (prefs.setLock.substringBefore('|', "") == "JP") {
            // A Japanese set: Korean cards use the same set codes and numbers, so switch between the two.
            prefs.cardLang = if (prefs.cardLang == "kr") "jp" else "kr"
            langBtn.text = Prefs.langLabel(prefs.readLang)
            lastSig = null
            wh.post { pending = null }
            setStatus(if (prefs.cardLang == "kr") "Korean cards from this set: Japanese printing's price for reference." else "Japanese cards from this set.")
            return
        }
        if (prefs.setLock.isNotEmpty()) {
            setStatus("The language follows the set you picked. Tap Set and pick Any set to change it.")
            return
        }
        val l = Prefs.LANGS[(Prefs.LANGS.indexOf(prefs.cardLang) + 1) % Prefs.LANGS.size]
        prefs.cardLang = l
        langBtn.text = Prefs.langLabel(l)
        lastSig = null
        wh.post { pending = null }
        val db = PriceDb.current
        setStatus(when {
            l == "cn" && db != null && db.cnCount == 0 -> "Chinese cards: tap Update prices now in the app to get the Chinese card list."
            l == "kr" -> "Korean cards: matched to the Japanese printing by set code and number."
            l == "cn" -> "Chinese cards: shows the English printing's price, for reference."
            else -> "Reading ${Prefs.langName(l)} cards."
        })
    }

    private fun styleSetBtn(on: Boolean) {
        setBtn.background = rounded(if (on) 0xFFFFCB05.toInt() else 0x33FFFFFF, dp(14f).toFloat())
        setBtn.setTextColor(if (on) 0xFF14181F.toInt() else Color.WHITE)
    }

    /** After the set picker: update the buttons, and move the card on screen into the picked set. */
    private fun applySetLock() {
        val lock = prefs.setLock
        val db = PriceDb.current
        lastLock = lock
        setBtn.text = "Set: " + Prefs.setLabel(lock, db)
        styleSetBtn(lock.isNotEmpty())
        langBtn.text = Prefs.langLabel(prefs.readLang)
        lastSig = null
        wh.post { pending = null }
        val setName = lock.substringAfter('|')
        noticeUntil = SystemClock.uptimeMillis() + 4000
        if (lock.isEmpty()) { setStatus("Matching cards from every set."); return }
        val m = shown
        if (m == null || db == null) { setStatus("Only matching cards from $setName."); return }
        val p = Matcher.inSet(db, m.product, lock)
        if (p == null) { setStatus("${m.product.name} isn't in $setName. Waiting for the next card."); return }
        if (p !== m.product) {
            shown = Match(if (m.kind == Kind.NAME_ONLY) Kind.CARD else m.kind, p, emptyList(), true,
                m.grader, m.grade, p.number, m.korean, m.pristine)
            render()
        }
        setStatus("Only matching cards from $setName.")
    }

    private fun setStatus(s: String) = main.post { if (::status.isInitialized) status.text = s }

    private val ticker = object : Runnable {
        override fun run() {
            if (!running) return
            if (prefs.setLock != lastLock) applySetLock()
            val m = shown
            if (m != null && !paused && !adjusting && SystemClock.uptimeMillis() > noticeUntil) {
                val age = (SystemClock.uptimeMillis() - shownAt) / 1000
                status.text = "Seen ${if (age < 1) "now" else "${age}s ago"} · read in ${lastReadMs} ms · prices ${PriceDb.current?.builtAt?.take(10) ?: ""}"
                if (age >= 2 && box.state == BoxView.State.HIT) box.state = BoxView.State.IDLE
            }
            main.postDelayed(this, 1000)
        }
    }

    // ---------- Showing a match ----------

    private fun show(m: Match) {
        val same = shown?.let { it.product.id == m.product.id && it.grade == m.grade && it.kind == m.kind } ?: false
        if (!same) { shown = m; render() }
        shownAt = SystemClock.uptimeMillis()
        if (!paused && !adjusting) box.state = BoxView.State.HIT
    }

    private fun pick(p: Product) {
        val m = shown ?: return
        shown = Match(if (m.kind == Kind.NAME_ONLY) Kind.CARD else m.kind, p,
            (listOf(m.product) + m.others).filter { it !== p }, true, m.grader, m.grade, p.number, m.korean, m.pristine)
        if (m.kind == Kind.SLAB && !p.isChinese && prefs.priceChartingToken.isNotEmpty() && !PriceCharting.has(p)) {
            val token = prefs.priceChartingToken
            Thread { PriceCharting.lookup(token, p); main.post { render() } }.start()
        }
        render()
    }

    private fun render() {
        val m = shown ?: return
        val db = PriceDb.current
        val fx = db?.eurToUsd ?: 1.08
        val p = m.product
        val main = p.mainPrice
        val cm = p.cardmarket
        fun cmUsd(i: Int): Double? = cm?.getOrNull(i)?.takeIf { !it.isNaN() }?.times(fx)

        // Korean and Chinese cards have no price source of their own: the price is another printing's, for reference.
        val ref = p.isChinese || m.korean
        val langTag = when { p.isChinese -> "CN"; m.korean -> "KR"; p.lang == "JP" -> "JP"; else -> "" }
        tag.text = when (m.kind) {
            Kind.CARD -> if (langTag.isNotEmpty()) "$langTag CARD" else "CARD"
            Kind.SLAB -> (listOfNotNull(m.grader, m.grade).joinToString(" ").ifEmpty { "SLAB" }) + if (ref) " $langTag" else ""
            Kind.SEALED -> "SEALED"
            Kind.NAME_ONLY -> if (ref) "$langTag NAME ONLY" else "NAME ONLY"
        }
        title.text = Product.baseName(p.name)
        sub.text = listOf(p.setName, p.number, p.rarity,
            when { p.isChinese -> "Chinese (Simplified)"; m.korean -> "Korean card · Japanese set"; p.lang == "JP" -> "Japanese"; else -> "" })
            .filter { it.isNotEmpty() }.joinToString(" · ")

        var value: Double? = main?.market ?: main?.mid ?: cmUsd(0)
        var label = if (main?.market != null) "TCGplayer market · ${main.sub}" else if (main?.mid != null) "TCGplayer mid · ${main.sub}" else "Cardmarket trend"
        var range: String? = null
        // CGC estimates from the near-mint price, worked out before value changes. Not for KR/CN reference prices.
        val est = if (ref || m.kind == Kind.SEALED) null else Graded.of(p, value)
        if (p.isChinese) {
            val r = p.refParts
            val en = r.getOrNull(0)?.let { Product.baseName(it) }.orEmpty()
            label = when {
                value != null -> "English printing's price, for reference: $en${r.getOrNull(2)?.takeIf { it.isNotEmpty() }?.let { " $it" } ?: ""}"
                en.isNotEmpty() -> "No price source for Chinese cards. English printing: $en"
                else -> "No price source for Chinese cards"
            }
        } else if (m.korean) {
            label = if (value != null) "Japanese printing's price, for reference (no Korean price source)" else "No price found"
        }

        if (m.kind == Kind.NAME_ONLY) {
            val all = (listOf(p) + m.others).filter { Product.baseName(it.name).equals(Product.baseName(p.name), true) }
            val vals = all.map { it.bestMarket }.filter { it > 0 }
            if (vals.size > 1) {
                range = "${money(vals.min())} – ${money(vals.max())}"
                value = vals.min()
                label = "Number not readable · ${all.size} printings · tap to pick"
            }
        }
        if (m.kind == Kind.SLAB && !p.isChinese) {
            val g = PriceCharting.cached(p)
            val gp = g?.let { PriceCharting.priceFor(it, m.grader, m.grade) }
            val slabEst = est?.let { Graded.forSlab(it, m.grader, m.grade, m.pristine) }
            when {
                gp != null -> { value = gp.second; label = "PriceCharting ${gp.first} · raw ${money(main?.market)}" + if (m.korean) " · Japanese printing" else "" }
                slabEst != null -> { label = "${slabEst.second} from raw ${money(value)}, not a sales price"; value = slabEst.first }
                prefs.priceChartingToken.isEmpty() -> label = "Raw card price · graded prices need a PriceCharting token"
                g == null && !PriceCharting.has(p) -> label = "Raw card price · getting graded price…"
                else -> label = "Raw card price · no graded price found"
            }
        }

        price.text = range ?: if (value == null && ref) "—" else money(value)
        price.setTextColor(if (ref) 0xFFB8BEC8.toInt() else 0xFFFFCB05.toInt())
        priceLabel.text = label
        val bits = ArrayList<String>()
        main?.low?.let { bits.add("Low ${money(it)}") }
        main?.mid?.let { bits.add("Mid ${money(it)}") }
        cmUsd(0)?.let { bits.add("CM ${money(it)}") }
        cmUsd(2)?.let { bits.add("CM 30d ${money(it)}") }
        val otherPrintings = p.prices.filter { it !== main && (it.market ?: it.mid) != null }
        if (m.kind == Kind.CARD && otherPrintings.isNotEmpty()) {
            bits.add(otherPrintings.joinToString(" · ") { "${short(it.sub)} ${money(it.market ?: it.mid)}" })
        }
        sources.text = bits.joinToString(" · ")
        graded.text = if (est == null || range != null || !prefs.showGraded) "" else Graded.line(est)
        val pct = prefs.maxBidPercent
        bid.text = if (ref) "" else value?.let { "Max bid ($pct%): ${money(it * pct / 100.0)}" } ?: ""
        for (v in listOf(price, priceLabel, graded, sources, bid)) v.visibility = if ((v as TextView).text.isNullOrEmpty()) View.GONE else View.VISIBLE
        tag.background = rounded(when (m.kind) {
            Kind.SLAB -> 0xFF7FB2FF.toInt(); Kind.SEALED -> 0xFFC79BFF.toInt(); Kind.NAME_ONLY -> 0xFFFF9F43.toInt()
            else -> if (ref) 0xFFB8BEC8.toInt() else 0xFFFFCB05.toInt()
        }, dp(6f).toFloat())

        // Other matches, tap one to switch.
        more.removeAllViews()
        if (expanded && m.others.isNotEmpty()) {
            more.visibility = View.VISIBLE
            more.addView(text(10.5f, 0xFF8A8F98.toInt()).apply { text = "Not right? Tap the one on screen:"; setPadding(0, dp(6f), 0, dp(2f)) })
            for (o in m.others.take(6)) {
                more.addView(text(12f, Color.WHITE).apply {
                    text = "${Product.baseName(o.name)} · ${o.setName.take(26)} ${o.number} · ${money(o.bestMarket.takeIf { it > 0 })}"
                    maxLines = 1; ellipsize = TextUtils.TruncateAt.END; maxWidth = dp(260f)
                    setPadding(dp(8f), dp(6f), dp(8f), dp(6f))
                    background = rounded(0x22FFFFFF, dp(8f).toFloat())
                    layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(4f) }
                    setOnClickListener { pick(o) }
                })
            }
        } else more.visibility = View.GONE
    }

    private fun short(sub: String) = when (sub) {
        "Reverse Holofoil" -> "Reverse"
        "Holofoil" -> "Holo"
        "1st Edition Holofoil" -> "1st Ed holo"
        else -> sub
    }
}
