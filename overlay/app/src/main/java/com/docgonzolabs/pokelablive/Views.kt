package com.docgonzolabs.pokelablive

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.view.View
import java.util.Locale

fun Context.dp(v: Float): Int = (v * resources.displayMetrics.density + 0.5f).toInt()

fun money(v: Double?): String = when {
    v == null || v.isNaN() -> "–"
    v >= 1000 -> String.format(Locale.US, "$%,.0f", v)
    else -> String.format(Locale.US, "$%,.2f", v)
}

fun rounded(color: Int, radius: Float, stroke: Int = 0, strokeColor: Int = 0) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = radius
    if (stroke > 0) setStroke(stroke, strokeColor)
}

/** The outline that marks the part of the screen that gets read. */
class BoxView(context: Context) : View(context) {
    enum class State { IDLE, HIT, PAUSED, ADJUST }

    var state = State.IDLE
        set(v) { field = v; invalidate() }

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = context.dp(2f).toFloat()
    }
    private val corner = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = context.dp(4f).toFloat()
        strokeCap = Paint.Cap.ROUND
    }
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        textSize = context.dp(13f).toFloat()
        setShadowLayer(4f, 0f, 1f, Color.BLACK)
    }

    override fun onDraw(c: Canvas) {
        val color = when (state) {
            State.HIT -> 0xFF35D07F.toInt()
            State.PAUSED -> 0xFF8A8F98.toInt()
            State.ADJUST -> 0xFFFFCB05.toInt()
            State.IDLE -> 0xCCFFFFFF.toInt()
        }
        paint.color = color
        corner.color = color
        paint.pathEffect = if (state == State.IDLE || state == State.PAUSED) DashPathEffect(floatArrayOf(18f, 12f), 0f) else null
        val s = paint.strokeWidth
        val r = RectF(s, s, width - s, height - s)
        c.drawRoundRect(r, 18f, 18f, paint)
        val l = context.dp(22f).toFloat()
        val o = corner.strokeWidth / 2
        // Corner marks, like a scanner.
        c.drawLine(o, o, l, o, corner); c.drawLine(o, o, o, l, corner)
        c.drawLine(width - o, o, width - l, o, corner); c.drawLine(width - o, o, width - o, l, corner)
        c.drawLine(o, height - o, l, height - o, corner); c.drawLine(o, height - o, o, height - l, corner)
        c.drawLine(width - o, height - o, width - l, height - o, corner); c.drawLine(width - o, height - o, width - o, height - l, corner)
        if (state == State.ADJUST) {
            c.drawText("Scan area: drag the dots to move and resize", context.dp(12f).toFloat(), context.dp(28f).toFloat(), label)
        } else if (state == State.PAUSED) {
            c.drawText("Paused", context.dp(12f).toFloat(), context.dp(28f).toFloat(), label)
        }
    }
}

/** A round handle for moving or resizing the scan area. */
class HandleView(context: Context, private val resize: Boolean) : View(context) {
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFFFCB05.toInt() }
    private val mark = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFF1F2A44.toInt(); strokeWidth = context.dp(2.5f).toFloat(); strokeCap = Paint.Cap.ROUND
    }

    override fun onDraw(c: Canvas) {
        val cx = width / 2f; val cy = height / 2f; val r = minOf(cx, cy) - 2
        c.drawCircle(cx, cy, r, fill)
        val a = r * 0.45f
        if (resize) {
            c.drawLine(cx - a, cy + a, cx + a, cy - a, mark)
            c.drawLine(cx + a, cy - a, cx + a * 0.1f, cy - a, mark); c.drawLine(cx + a, cy - a, cx + a, cy - a * 0.1f, mark)
            c.drawLine(cx - a, cy + a, cx - a * 0.1f, cy + a, mark); c.drawLine(cx - a, cy + a, cx - a, cy + a * 0.1f, mark)
        } else {
            c.drawLine(cx - a, cy, cx + a, cy, mark); c.drawLine(cx, cy - a, cx, cy + a, mark)
        }
    }
}
