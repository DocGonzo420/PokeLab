package com.docgonzolabs.pokelablive

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.TextUtils
import android.util.Log
import android.util.Size
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.UseCaseGroup
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min

/**
 * Card show mode: the same reader and offline prices as the stream overlay,
 * but reading the phone's camera. Hold a card, slab label or box inside the
 * frame and its value shows with your offer numbers. Cards can be added to a
 * stack to price a pile at once.
 */
class ShowActivity : ComponentActivity() {

    private companion object { const val TAG = "PokeLabShow" }

    private lateinit var prefs: Prefs
    private val ui = Handler(Looper.getMainLooper())
    private lateinit var exec: ExecutorService

    // Camera
    private lateinit var previewView: PreviewView
    private lateinit var guide: GuideView
    private var camera: Camera? = null
    private var provider: ProcessCameraProvider? = null
    @Volatile private var guideFrac = RectF(0.1f, 0.1f, 0.9f, 0.6f)
    @Volatile private var paused = false
    private var torch = false

    // Text readers (analysis thread)
    private var latinReader: TextRecognizer? = null
    private var chineseReader: TextRecognizer? = null
    private fun textReader(lang: String): TextRecognizer =
        if (lang == "cn") chineseReader ?: TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build()).also { chineseReader = it }
        else latinReader ?: TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).also { latinReader = it }

    // Matching (analysis thread)
    private var pending: Match? = null
    @Volatile private var lastReadMs = 0L

    // What's shown (main thread)
    private var shown: Match? = null
    private var shownAt = 0L
    private var cond = Condition.NM
    private var expanded = false
    /** After you pick a printing by hand, reads of that same card don't switch it back. */
    private var pinned: Set<Long> = emptySet()
    private val stack = ArrayList<StackItem>()

    // Views
    private lateinit var topBar: LinearLayout
    private lateinit var panel: LinearLayout
    private lateinit var tag: TextView
    private lateinit var titleText: TextView
    private lateinit var sub: TextView
    private lateinit var price: TextView
    private lateinit var condBtn: TextView
    private lateinit var priceLabel: TextView
    private lateinit var sources: TextView
    private lateinit var graded: TextView
    private lateinit var offers: TextView
    private lateinit var vendor: TextView
    private lateinit var more: LinearLayout
    private lateinit var status: TextView
    private lateinit var pauseBtn: TextView
    private lateinit var torchBtn: TextView
    private lateinit var langBtn: TextView
    private lateinit var setBtn: TextView
    private var lastLock: String? = null
    private var noticeUntil = 0L
    private lateinit var matchesBtn: TextView
    private lateinit var addBtn: TextView
    private lateinit var stackBtn: TextView
    private lateinit var stackSheet: FrameLayout
    private lateinit var stackList: LinearLayout
    private lateinit var stackTotals: TextView

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) startCamera()
        else status.text = "Poke Lab Live needs the camera for card show mode. Tap Scan to ask again."
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        exec = Executors.newSingleThreadExecutor()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(buildUi())
        loadStack()
        renderStackButton()
        Thread { loadPrices() }.start()
        if (hasCamera()) startCamera() else askCamera.launch(Manifest.permission.CAMERA)
        ui.postDelayed(ticker, 1000)
        // Back closes the stack first, then the camera.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (stackSheet.visibility == View.VISIBLE) stackSheet.visibility = View.GONE else finish()
            }
        })
    }

    override fun onResume() {
        super.onResume()
        applySetLock()
    }

    /** After the set picker: update the buttons, and move the card on screen into the picked set. */
    private fun applySetLock() {
        val lock = prefs.setLock
        val db = PriceDb.current
        setBtn.text = Prefs.setLabel(lock, db)
        styleSetBtn(lock.isNotEmpty())
        langBtn.text = Prefs.langLabel(prefs.readLang)
        val before = lastLock
        lastLock = lock
        if (before == null || before == lock) return
        exec.execute { pending = null }
        val setName = lock.substringAfter('|')
        val m = shown
        noticeUntil = SystemClock.uptimeMillis() + 4000
        if (lock.isEmpty()) { setStatus("Matching cards from every set."); return }
        if (m == null || db == null) { setStatus("Only matching cards from $setName."); return }
        val p = Matcher.inSet(db, m.product, lock)
        if (p == null) {
            setStatus("${m.product.name} isn't in $setName. Hold the next card in the frame.")
            return
        }
        if (p !== m.product) {
            shown = Match(if (m.kind == Kind.NAME_ONLY) Kind.CARD else m.kind, p, emptyList(), true,
                m.grader, m.grade, p.number, m.korean, m.pristine)
            pinned = emptySet()
            expanded = false
            render()
        }
        setStatus("Only matching cards from $setName.")
    }

    private fun styleSetBtn(on: Boolean) {
        setBtn.background = rounded(if (on) 0xFFFFCB05.toInt() else 0x55000000, dp(16f).toFloat())
        setBtn.setTextColor(if (on) 0xFF14181F.toInt() else Color.WHITE)
    }

    override fun onDestroy() {
        ui.removeCallbacksAndMessages(null)
        try { provider?.unbindAll() } catch (_: Exception) {}
        exec.execute {
            try { latinReader?.close() } catch (_: Exception) {}
            try { chineseReader?.close() } catch (_: Exception) {}
        }
        exec.shutdown()
        super.onDestroy()
    }

    private fun hasCamera() = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    private fun loadPrices() {
        setStatus("Loading prices…")
        var db = PriceDb.current ?: PriceDb.load(this)
        if (db == null) {
            setStatus("Downloading prices (first time)…")
            val err = PriceDb.download(this)
            db = PriceDb.current
            if (err != null && db == null) { setStatus(err); return }
        }
        ui.post { if (::setBtn.isInitialized) setBtn.text = Prefs.setLabel(prefs.setLock, PriceDb.current) }
        db?.let {
            setStatus("Ready · ${String.format(Locale.US, "%,d", it.products.size)} cards from ${it.builtAt.take(10)} · works offline")
        }
    }

    // ---------- Camera ----------

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            val provider = try { future.get() } catch (e: Exception) { setStatus("Couldn't open the camera: ${e.message}"); return@addListener }
            previewView.post { bind(provider) }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun bind(provider: ProcessCameraProvider) {
        if (isFinishing || isDestroyed) return
        this.provider = provider
        val selector = ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
            .setResolutionStrategy(ResolutionStrategy(Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
            .build()
        val preview = Preview.Builder().setResolutionSelector(selector).build()
        preview.setSurfaceProvider(previewView.surfaceProvider)
        val analysis = ImageAnalysis.Builder()
            .setResolutionSelector(selector)
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
            .build()
        analysis.setAnalyzer(exec) { img -> analyze(img) }
        // The view port makes the picture that's read match what the screen shows.
        val group = UseCaseGroup.Builder().addUseCase(preview).addUseCase(analysis)
        previewView.viewPort?.let { group.setViewPort(it) }
        try {
            provider.unbindAll()
            camera = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, group.build())
            torchBtn.visibility = if (camera?.cameraInfo?.hasFlashUnit() == true) View.VISIBLE else View.GONE
        } catch (e: Exception) {
            Log.e(TAG, "bind", e)
            setStatus("Couldn't open the camera: ${e.message}")
        }
    }

    private fun analyze(img: ImageProxy) {
        try {
            if (paused) return
            val db = PriceDb.current ?: return
            val t0 = SystemClock.uptimeMillis()
            val full = img.toBitmap()
            val c = Rect(img.cropRect)
            if (!c.intersect(0, 0, full.width, full.height) || c.width() < 50 || c.height() < 50) c.set(0, 0, full.width, full.height)
            val m = Matrix().apply { postRotate(img.imageInfo.rotationDegrees.toFloat()) }
            val upright = Bitmap.createBitmap(full, c.left, c.top, c.width(), c.height(), m, true)

            // Only the frame (a little past it), so cards next to it on the table aren't read.
            val g = guideFrac
            val padX = g.width() * 0.06f; val padY = g.height() * 0.06f
            val r = Rect(
                ((g.left - padX) * upright.width).toInt(), ((g.top - padY) * upright.height).toInt(),
                ((g.right + padX) * upright.width).toInt(), ((g.bottom + padY) * upright.height).toInt())
            if (!r.intersect(0, 0, upright.width, upright.height) || r.width() < 60 || r.height() < 60) return
            val cut = Bitmap.createBitmap(upright, r.left, r.top, r.width(), r.height())
            // Small print reads better a little bigger.
            val scale = if (cut.width < 1000) min(2f, 1100f / cut.width) else 1f
            val input = if (scale > 1.05f) Bitmap.createScaledBitmap(cut, (cut.width * scale).toInt(), (cut.height * scale).toInt(), true) else cut

            val lang = prefs.readLang
            val setLock = prefs.setLock
            val result = Tasks.await(textReader(lang).process(InputImage.fromBitmap(input, 0)), 3, TimeUnit.SECONDS)
            val lines = ArrayList<String>()
            for (b in result.textBlocks) for (l in b.lines) lines.add(l.text)
            if (paused || lang != prefs.readLang || setLock != prefs.setLock) return
            val match = Matcher.match(db, lines, lang, setLock)
            lastReadMs = SystemClock.uptimeMillis() - t0
            if (match == null) return
            val p = pending
            val confirmed = match.strong || (p != null && p.product.id == match.product.id && p.grade == match.grade)
            if (!confirmed) { pending = match; return }
            pending = null
            ui.post { show(match) }
            if (match.kind == Kind.SLAB && !match.product.isChinese && prefs.priceChartingToken.isNotEmpty() && !PriceCharting.has(match.product)) {
                val token = prefs.priceChartingToken
                Thread {
                    PriceCharting.lookup(token, match.product)
                    ui.post { if (shown?.product?.id == match.product.id) render() }
                }.start()
            }
        } catch (t: Throwable) {
            Log.w(TAG, "read", t)
        } finally {
            img.close()
        }
    }

    private fun focusAt(x: Float, y: Float) {
        val cam = camera ?: return
        val point = previewView.meteringPointFactory.createPoint(x, y)
        try {
            cam.cameraControl.startFocusAndMetering(
                FocusMeteringAction.Builder(point).setAutoCancelDuration(4, TimeUnit.SECONDS).build())
        } catch (_: Exception) {}
    }

    // ---------- Showing a match ----------

    private fun show(m: Match) {
        if (paused) return
        val cur = shown
        val same = cur != null && cur.product.id == m.product.id && cur.grade == m.grade && cur.kind == m.kind
        shownAt = SystemClock.uptimeMillis()
        if (same) return
        // You picked this card's printing by hand: keep your pick while the same card stays in view.
        if (m.product.id in pinned) return
        pinned = emptySet()
        shown = m
        cond = Condition.NM
        expanded = false
        render()
        guide.hit()
        previewView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
    }

    private fun pick(p: Product) {
        val m = shown ?: return
        val all = listOf(m.product) + m.others
        shown = Match(if (m.kind == Kind.NAME_ONLY) Kind.CARD else m.kind, p,
            all.filter { it !== p }, true, m.grader, m.grade, p.number, m.korean, m.pristine)
        pinned = all.map { it.id }.toSet()
        expanded = false
        if (m.kind == Kind.SLAB && !p.isChinese && prefs.priceChartingToken.isNotEmpty() && !PriceCharting.has(p)) {
            val token = prefs.priceChartingToken
            Thread { PriceCharting.lookup(token, p); ui.post { render() } }.start()
        }
        render()
    }

    /** The value after condition, or null when it shouldn't drive offers. */
    private fun planValue(v: Valuation): Double? {
        val base = v.value ?: return null
        return if (v.raw) base * cond.factor else base
    }

    private fun render() {
        val m = shown ?: return
        val v = Valuation.of(m, prefs)
        tag.text = v.tag
        tag.background = rounded(when (m.kind) {
            Kind.SLAB -> 0xFF7FB2FF.toInt(); Kind.SEALED -> 0xFFC79BFF.toInt(); Kind.NAME_ONLY -> 0xFFFF9F43.toInt()
            else -> if (v.reference) 0xFFB8BEC8.toInt() else 0xFFFFCB05.toInt()
        }, dp(6f).toFloat())
        titleText.text = v.title
        sub.text = v.sub
        val value = planValue(v)
        price.text = if (v.raw && cond != Condition.NM && !v.unsure && value != null) money(value) else v.shown
        price.setTextColor(if (v.reference) 0xFFB8BEC8.toInt() else 0xFFFFCB05.toInt())
        condBtn.visibility = if (v.raw && v.value != null) View.VISIBLE else View.GONE
        condBtn.text = cond.label
        priceLabel.text = if (v.raw && cond != Condition.NM && v.value != null)
            "${cond.label} at ${(cond.factor * 100).toInt()}% of near mint ${money(v.value)} · ${v.label}" else v.label
        sources.text = v.sources
        graded.text = if (prefs.showGraded) v.graded else ""

        val o = prefs.showOfferPercent; val x = prefs.showMaxPercent
        offers.text = when {
            (v.reference && !v.korean) || value == null -> ""
            v.unsure -> "Pick the printing (Other matches) for offer numbers"
            else -> "Offer ${money(value * o / 100.0)} ($o%) · pay up to ${money(value * x / 100.0)} ($x%)" +
                if (v.korean) " · from the Japanese price" else ""
        }
        vendor.text = if ((v.reference && !v.korean) || v.unsure || value == null) "" else
            "Selling to a vendor: cash usually ${money(value * 0.60)}–${money(value * 0.70)} · trade credit ${money(value * 0.75)}–${money(value * 0.85)}"
        for (t in listOf(tag, sub, price, priceLabel, graded, sources, offers, vendor)) t.visibility = if (t.text.isNullOrEmpty()) View.GONE else View.VISIBLE
        matchesBtn.visibility = if (m.others.isNotEmpty()) View.VISIBLE else View.GONE
        addBtn.visibility = View.VISIBLE

        more.removeAllViews()
        if (expanded && m.others.isNotEmpty()) {
            more.visibility = View.VISIBLE
            more.addView(text(11f, 0xFF8A8F98.toInt()).apply { text = "Not right? Tap the card you're holding:"; setPadding(0, dp(6f), 0, dp(2f)) })
            for (p in m.others.take(8)) {
                more.addView(text(13f, Color.WHITE).apply {
                    text = "${Product.baseName(p.name)} · ${p.setName.take(28)} ${p.number} · ${money(p.bestMarket.takeIf { it > 0 })}"
                    maxLines = 1; ellipsize = TextUtils.TruncateAt.END
                    setPadding(dp(10f), dp(9f), dp(10f), dp(9f))
                    background = rounded(0x22FFFFFF, dp(8f).toFloat())
                    layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(4f) }
                    setOnClickListener { pick(p) }
                })
            }
        } else more.visibility = View.GONE
        matchesBtn.text = if (expanded) "Hide matches" else "Other matches"
    }

    // ---------- Controls ----------

    private fun togglePause() {
        if (!hasCamera()) { askCamera.launch(Manifest.permission.CAMERA); return }
        paused = !paused
        pauseBtn.text = if (paused) "Scan" else "Hold"
        guide.paused = paused
        if (!paused) exec.execute { pending = null }
        setStatus(if (paused) "Holding this card. Tap Scan to read the next one." else "Reading…")
    }

    private fun toggleTorch() {
        val cam = camera ?: return
        torch = !torch
        cam.cameraControl.enableTorch(torch)
        torchBtn.text = if (torch) "Light on" else "Light"
        torchBtn.background = rounded(if (torch) 0xFFFFCB05.toInt() else 0x55000000, dp(16f).toFloat())
        torchBtn.setTextColor(if (torch) 0xFF14181F.toInt() else Color.WHITE)
    }

    /** Auto → EN → JP → KR → CN → Auto. */
    private fun nextLang() {
        val lockLang = prefs.setLock.substringBefore('|', "")
        if (lockLang == "JP") {
            // A Japanese set: Korean cards use the same set codes and numbers, so switch between the two.
            prefs.cardLang = if (prefs.cardLang == "kr") "jp" else "kr"
            langBtn.text = Prefs.langLabel(prefs.readLang)
            exec.execute { pending = null }
            shown?.let { if (it.korean != (prefs.cardLang == "kr")) { shown = Match(it.kind, it.product, it.others, it.strong, it.grader, it.grade, it.numberRead, prefs.cardLang == "kr", it.pristine); render() } }
            setStatus(if (prefs.cardLang == "kr") "Korean cards from this set: valued from the Japanese printing." else "Japanese cards from this set.")
            return
        }
        if (prefs.setLock.isNotEmpty()) {
            setStatus("The language follows the set you picked. Tap the set button and pick Any set to change it.")
            return
        }
        val l = Prefs.LANGS[(Prefs.LANGS.indexOf(prefs.cardLang) + 1) % Prefs.LANGS.size]
        prefs.cardLang = l
        langBtn.text = Prefs.langLabel(l)
        exec.execute { pending = null }
        val db = PriceDb.current
        setStatus(when {
            l == "cn" && db != null && db.cnCount == 0 -> "Chinese cards: tap Update prices now in the app to get the Chinese card list."
            l == "kr" -> "Korean cards: matched to the Japanese printing by set code and number, valued from its price."
            l == "cn" -> "Chinese cards: shows the English printing's price, for reference."
            else -> "Reading ${Prefs.langName(l)} cards."
        })
    }

    private fun setStatus(s: String) = ui.post { if (::status.isInitialized) status.text = s }

    private val ticker = object : Runnable {
        override fun run() {
            if (shown != null && !paused && SystemClock.uptimeMillis() > noticeUntil) {
                val age = (SystemClock.uptimeMillis() - shownAt) / 1000
                status.text = "Seen ${if (age < 1) "now" else "${age}s ago"} · read in $lastReadMs ms · prices ${PriceDb.current?.builtAt?.take(10) ?: ""}"
            }
            ui.postDelayed(this, 1000)
        }
    }

    // ---------- Stack ----------

    private class StackItem(val name: String, val detail: String, val value: Double?, val reference: Boolean, val korean: Boolean = false)

    private fun addToStack() {
        val m = shown ?: return
        val v = Valuation.of(m, prefs)
        val value = if (v.unsure) null else planValue(v)
        val detail = listOf(v.tag, m.product.setName, m.product.number, if (v.raw && value != null) cond.label else "")
            .filter { it.isNotEmpty() }.joinToString(" · ")
        stack.add(StackItem(v.title, detail, value, v.reference && !v.korean, v.korean))
        saveStack()
        renderStackButton()
        addBtn.text = "Added ✓"
        ui.postDelayed({ addBtn.text = "Add to stack" }, 1200)
    }

    private fun stackSum() = stack.filter { !it.reference }.sumOf { it.value ?: 0.0 }

    private fun renderStackButton() {
        stackBtn.text = if (stack.isEmpty()) "Stack" else "Stack ${stack.size} · ${money(stackSum())}"
    }

    private fun openStack() {
        stackList.removeAllViews()
        if (stack.isEmpty()) {
            stackList.addView(text(14f, 0xFFB8BEC8.toInt()).apply {
                text = "Nothing here yet. Scan a card and tap Add to stack to price a pile, a binder page or a trade."
                setPadding(0, dp(8f), 0, dp(8f))
            })
        }
        stack.forEachIndexed { i, s ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(10f), dp(8f), dp(8f), dp(8f))
                background = rounded(0x1AFFFFFF, dp(10f).toFloat())
                layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(6f) }
            }
            val words = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            words.addView(text(14f, Color.WHITE, true).apply { text = s.name; maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
            words.addView(text(11.5f, 0xFF8A8F98.toInt()).apply { text = s.detail; maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
            row.addView(words, LinearLayout.LayoutParams(0, -2, 1f))
            row.addView(text(14f, if (s.reference) 0xFFB8BEC8.toInt() else 0xFFFFCB05.toInt(), true).apply {
                text = when { s.value == null -> "no price"; s.reference -> "ref ${money(s.value)}"; else -> money(s.value) }
                setPadding(dp(8f), 0, dp(8f), 0)
            })
            row.addView(chip("Remove") { stack.removeAt(i); saveStack(); renderStackButton(); openStack() })
            stackList.addView(row)
        }
        val sum = stackSum()
        val o = prefs.showOfferPercent; val x = prefs.showMaxPercent
        val refs = stack.count { it.reference }
        val koreans = stack.count { it.korean && it.value != null }
        val unpriced = stack.count { it.value == null && !it.reference }
        stackTotals.text = if (stack.isEmpty()) "" else buildString {
            append("${stack.size} item${if (stack.size == 1) "" else "s"} · market ${money(sum)}\n")
            append("Offer ${money(sum * o / 100.0)} ($o%) · pay up to ${money(sum * x / 100.0)} ($x%)\n")
            append("Vendor cash ${money(sum * 0.60)}–${money(sum * 0.70)} · trade credit ${money(sum * 0.75)}–${money(sum * 0.85)}")
            if (koreans > 0) append("\n$koreans Korean card${if (koreans == 1) "" else "s"} valued from the Japanese printing.")
            if (refs > 0) append("\n$refs Chinese card${if (refs == 1) "" else "s"} left out of the totals (English price for reference only).")
            if (unpriced > 0) append("\n$unpriced item${if (unpriced == 1) "" else "s"} with no price (number unreadable or no price found).")
        }
        stackSheet.visibility = View.VISIBLE
    }

    private fun saveStack() {
        val a = JSONArray()
        for (s in stack) a.put(JSONObject().put("n", s.name).put("d", s.detail).put("v", s.value ?: JSONObject.NULL).put("r", s.reference).put("k", s.korean))
        prefs.showStack = a.toString()
    }

    private fun loadStack() {
        stack.clear()
        try {
            val a = JSONArray(prefs.showStack)
            for (i in 0 until a.length()) {
                val o = a.getJSONObject(i)
                stack.add(StackItem(o.optString("n"), o.optString("d"), if (o.isNull("v")) null else o.optDouble("v"), o.optBoolean("r"), o.optBoolean("k")))
            }
        } catch (_: Exception) {}
    }

    // ---------- Layout ----------

    private fun text(size: Float, color: Int, bold: Boolean = false) = TextView(this).apply {
        textSize = size
        setTextColor(color)
        if (bold) typeface = Typeface.DEFAULT_BOLD
        setLineSpacing(0f, 1.1f)
    }

    private fun chip(label: String, onClick: () -> Unit) = text(13.5f, Color.WHITE, true).apply {
        text = label
        gravity = Gravity.CENTER
        setPadding(dp(14f), dp(9f), dp(14f), dp(9f))
        background = rounded(0x33FFFFFF, dp(16f).toFloat())
        setOnClickListener { onClick() }
    }

    private fun topChip(label: String, onClick: () -> Unit) = chip(label, onClick).apply {
        setPadding(dp(11f), dp(9f), dp(11f), dp(9f))
        maxLines = 1
        background = rounded(0x55000000, dp(16f).toFloat())
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun buildUi(): View {
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }

        previewView = PreviewView(this).apply { scaleType = PreviewView.ScaleType.FILL_CENTER }
        root.addView(previewView, FrameLayout.LayoutParams(-1, -1))
        previewView.setOnTouchListener { _, e ->
            if (e.actionMasked == MotionEvent.ACTION_UP) focusAt(e.x, e.y)
            true
        }

        guide = GuideView(this) { rect, w, h ->
            if (w > 0 && h > 0) guideFrac = RectF(rect.left / w, rect.top / h, rect.right / w, rect.bottom / h)
        }
        root.addView(guide, FrameLayout.LayoutParams(-1, -1))

        // Top: back, language, light, hold.
        topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12f), dp(10f), dp(12f), dp(10f))
        }
        val gap = { LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(6f) } }
        topBar.addView(topChip("✕") { finish() })
        topBar.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        setBtn = topChip(Prefs.setLabel(prefs.setLock, PriceDb.current)) { SetPickerActivity.open(this) }
        langBtn = topChip(Prefs.langLabel(prefs.readLang)) { nextLang() }
        torchBtn = topChip("Light") { toggleTorch() }
        pauseBtn = topChip("Hold") { togglePause() }
        topBar.addView(setBtn, gap()); topBar.addView(langBtn, gap()); topBar.addView(torchBtn, gap()); topBar.addView(pauseBtn, gap())
        root.addView(topBar, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))

        // Bottom: the price panel.
        panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16f), dp(14f), dp(16f), dp(14f))
            background = rounded(0xF014181F.toInt(), dp(18f).toFloat())
        }
        val head = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        tag = text(10.5f, 0xFF14181F.toInt(), true).apply { setPadding(dp(6f), dp(1f), dp(6f), dp(1f)); visibility = View.GONE }
        titleText = text(17f, Color.WHITE, true).apply {
            maxLines = 1; ellipsize = TextUtils.TruncateAt.END; setPadding(dp(8f), 0, 0, 0)
            text = "Hold a card inside the frame"
        }
        head.addView(tag); head.addView(titleText, LinearLayout.LayoutParams(0, -2, 1f))
        sub = text(12f, 0xFFB8BEC8.toInt()).apply {
            maxLines = 2; ellipsize = TextUtils.TruncateAt.END
            text = "Fill the frame with the card so its number (like 120/084) is sharp. For a slab, put its label in the frame. Tap the picture to focus."
        }
        val priceRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        price = text(32f, 0xFFFFCB05.toInt(), true).apply { visibility = View.GONE }
        condBtn = chip("NM") { cond = cond.next(); render() }.apply { visibility = View.GONE }
        priceRow.addView(price, LinearLayout.LayoutParams(0, -2, 1f)); priceRow.addView(condBtn)
        priceLabel = text(11f, 0xFFB8BEC8.toInt()).apply { visibility = View.GONE }
        sources = text(12f, 0xFFE6E8EC.toInt()).apply { visibility = View.GONE }
        graded = text(12f, 0xFF7FB2FF.toInt()).apply { visibility = View.GONE }
        offers = text(14f, 0xFF35D07F.toInt(), true).apply { visibility = View.GONE; setPadding(0, dp(6f), 0, 0) }
        vendor = text(12f, 0xFFB8BEC8.toInt()).apply { visibility = View.GONE }
        more = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; visibility = View.GONE }
        status = text(10.5f, 0xFF8A8F98.toInt()).apply { setPadding(0, dp(6f), 0, 0) }
        val controls = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(10f), 0, 0) }
        matchesBtn = chip("Other matches") { expanded = !expanded; render() }.apply { visibility = View.GONE }
        addBtn = chip("Add to stack") { addToStack() }.apply { visibility = View.GONE }
        stackBtn = chip("Stack") { openStack() }
        val cgap = LinearLayout.LayoutParams(-2, -2).apply { marginEnd = dp(6f) }
        controls.addView(matchesBtn, cgap); controls.addView(addBtn, LinearLayout.LayoutParams(cgap)); controls.addView(stackBtn)
        for (v in listOf(head, sub, priceRow, priceLabel, graded, sources, offers, vendor, more, status)) panel.addView(v)
        panel.addView(android.widget.HorizontalScrollView(this).apply { isHorizontalScrollBarEnabled = false; addView(controls) })
        val panelWrap = ScrollView(this).apply { isFillViewport = false; addView(panel) }
        root.addView(panelWrap, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM).apply {
            leftMargin = dp(8f); rightMargin = dp(8f); bottomMargin = dp(8f)
        })
        // Keep the panel from covering the frame on short screens.
        root.viewTreeObserver.addOnGlobalLayoutListener {
            val maxH = (root.height * 0.46f).toInt()
            if (panelWrap.height > maxH) panelWrap.layoutParams = (panelWrap.layoutParams as FrameLayout.LayoutParams).apply { height = maxH }
        }

        // The stack, over everything.
        stackSheet = FrameLayout(this).apply {
            setBackgroundColor(0xF2111318.toInt()); visibility = View.GONE
            isClickable = true
        }
        val sheetCol = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(18f), dp(18f), dp(18f), dp(18f)) }
        val sheetHead = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        sheetHead.addView(text(22f, Color.WHITE, true).apply { text = "Stack" }, LinearLayout.LayoutParams(0, -2, 1f))
        sheetHead.addView(chip("Clear") {
            stack.clear(); saveStack(); renderStackButton(); openStack()
        }, LinearLayout.LayoutParams(-2, -2).apply { marginEnd = dp(6f) })
        sheetHead.addView(chip("Done") { stackSheet.visibility = View.GONE })
        sheetCol.addView(sheetHead)
        stackTotals = text(14f, 0xFF35D07F.toInt(), true).apply { setPadding(0, dp(10f), 0, dp(6f)) }
        sheetCol.addView(stackTotals)
        stackList = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        sheetCol.addView(stackList)
        sheetCol.addView(text(11f, 0xFF6B7280.toInt()).apply {
            text = "Totals use each card's value at the condition you set. Vendor ranges are what card show vendors usually pay, the same as Con Mode."
            setPadding(0, dp(12f), 0, 0)
        })
        stackSheet.addView(ScrollView(this).apply { addView(sheetCol) }, FrameLayout.LayoutParams(-1, -1))
        root.addView(stackSheet, FrameLayout.LayoutParams(-1, -1))

        // Android 15 draws under the status and navigation bars: keep the controls clear of them.
        root.setOnApplyWindowInsetsListener { _, insets ->
            val (top, bottom) = if (Build.VERSION.SDK_INT >= 30) {
                val b = insets.getInsets(WindowInsets.Type.systemBars())
                b.top to b.bottom
            } else {
                @Suppress("DEPRECATION")
                insets.systemWindowInsetTop to insets.systemWindowInsetBottom
            }
            topBar.setPadding(dp(12f), dp(10f) + top, dp(12f), dp(10f))
            (panelWrap.layoutParams as FrameLayout.LayoutParams).bottomMargin = dp(8f) + bottom
            panelWrap.requestLayout()
            stackSheet.setPadding(0, top, 0, bottom)
            guide.topInset = top
            insets
        }
        return root
    }
}

/**
 * The card-shaped frame over the camera picture. Everything outside it is
 * dimmed. It flashes green when a new card is read.
 */
class GuideView(context: Context, private val onFrame: (RectF, Float, Float) -> Unit) : View(context) {
    var paused = false
        set(v) { field = v; invalidate() }
    var topInset = 0
        set(v) { field = v; requestLayout() }
    private var hitUntil = 0L
    private val frame = RectF()
    private val dim = Paint().apply { color = 0x88000000.toInt() }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = context.dp(3f).toFloat() }
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE; textSize = context.dp(13f).toFloat(); textAlign = Paint.Align.CENTER
        setShadowLayer(4f, 0f, 1f, Color.BLACK)
    }
    private val path = Path()

    fun hit() { hitUntil = SystemClock.uptimeMillis() + 700; invalidate(); postDelayed({ invalidate() }, 720) }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        val w = width.toFloat(); val h = height.toFloat()
        if (w <= 0 || h <= 0) return
        // A card is 63 x 88 mm. Sit it in the upper half, above the price panel.
        val top0 = topInset + context.dp(64f).toFloat()
        var fh = h * 0.44f
        var fw = fh * 63f / 88f
        if (fw > w * 0.82f) { fw = w * 0.82f; fh = fw * 88f / 63f }
        frame.set((w - fw) / 2f, top0, (w + fw) / 2f, top0 + fh)
        onFrame(RectF(frame), w, h)
        invalidate()
    }

    override fun onDraw(c: Canvas) {
        val r = context.dp(14f).toFloat()
        path.reset()
        path.fillType = Path.FillType.EVEN_ODD
        path.addRect(0f, 0f, width.toFloat(), height.toFloat(), Path.Direction.CW)
        path.addRoundRect(frame, r, r, Path.Direction.CW)
        c.drawPath(path, dim)
        line.color = when {
            SystemClock.uptimeMillis() < hitUntil -> 0xFF35D07F.toInt()
            paused -> 0xFF8A8F98.toInt()
            else -> 0xEEFFFFFF.toInt()
        }
        c.drawRoundRect(frame, r, r, line)
        if (paused) c.drawText("Holding · tap Scan for the next card", frame.centerX(), frame.bottom + context.dp(20f), label)
    }
}
