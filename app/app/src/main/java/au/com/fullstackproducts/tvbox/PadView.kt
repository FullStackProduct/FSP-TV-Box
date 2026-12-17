package au.com.fullstackproducts.tvbox

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.os.SystemClock
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.max
import kotlin.math.hypot
import kotlin.math.min

/**
 * One big pad that does everything a thumb needs without looking down:
 *
 *  - tap near an edge: move that way
 *  - tap in the middle: OK
 *  - drag: scroll
 *  - circle around the middle while a film is on: the pad becomes a dial that winds
 *    the film forward or back, further the faster it is turned
 *  - hold: back. A circle with a back arrow grows in the middle while the finger is
 *    held, and back happens when it is full.
 *
 * Each of these gives a short buzz.
 *
 * The pad is square and can sit higher or lower on the screen: drag the grip in its
 * top right corner up or down. It shares its room with a tray of buttons. Dragged
 * past the middle the two change places, so the pad can go all the way to the bottom
 * with the buttons above it.
 */
class PadView @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null) : View(context, attrs) {

    enum class Tap { UP, RIGHT, DOWN, LEFT, OK }

    var onTap: ((Tap) -> Unit)? = null
    var onScroll: ((dx: Float, dy: Float) -> Unit)? = null
    var onBack: (() -> Unit)? = null

    /** The dial was turned: wind the film by this many seconds, back when negative. */
    var onWind: ((seconds: Float) -> Unit)? = null
    var onWindEnd: (() -> Unit)? = null

    /** There is a film or song on the TV, so circling the middle winds it. */
    var windReady = false
        set(value) { if (field != value) { field = value; invalidate() } }

    /** Where the film is now, to show in the middle of the dial. part runs from 0 to 1. */
    fun showWound(at: String, of: String, part: Float) {
        woundAt = at; woundOf = of; woundPart = part.coerceIn(0f, 1f)
        if (winding) invalidate()
    }

    /** Called when the pad has been dragged to a new place. */
    var onMoved: ((position: Float, trayAbove: Boolean) -> Unit)? = null

    /** The buttons that share the room with the pad. They sit under it, or above it when trayAbove is set. */
    var tray: View? = null
        set(value) { field = value; requestLayout() }
    var trayAbove = false
        set(value) { field = value; place() }

    /** Where the pad sits in the room it has: 0 is the top, 1 the bottom. */
    var position = 1f
        set(value) { field = value.coerceIn(0f, 1f); place() }

    /** The middle is drawn in the accent colour while the pointer is on, because it clicks. */
    var pointerOn = false
        set(value) { field = value; invalidate() }

    private val density = resources.displayMetrics.density
    private val slop = ViewConfiguration.get(context).scaledTouchSlop * 1.5f

    // The pad and OK are drawn as raised surfaces: lit from above, with a shadow below.
    private val surface = Paint(Paint.ANTI_ALIAS_FLAG)
    private val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val button = Paint(Paint.ANTI_ALIAS_FLAG)
    private val pressed = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF141929.toInt() }
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val arrow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = context.getColor(R.color.grey); style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
    }
    private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create("sans-serif-black", Typeface.NORMAL)
    }
    private val hint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        color = 0xFF5A6377.toInt()
    }
    private val hold = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.getColor(R.color.spark) }
    private val backArrow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = context.getColor(R.color.ink); style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
    }
    private val haptics = Haptics(context)

    private val shape = RectF()
    private val chevron = Path()

    private var cx = 0f
    private var cy = 0f
    private var bottom = 0f          // where the pad's surface ends
    private var middle = 0f          // radius of the OK area

    private var downX = 0f
    private var downY = 0f
    private var lastX = 0f
    private var lastY = 0f
    private var downAt = 0L
    private var touching = false
    private var dragging = false
    private var wentBack = false
    private var holdShown = false
    private var scrolled = 0f        // finger travel since the last scroll tick
    private var moving = false       // being dragged by its grip

    // Circling the middle. A touch that starts on the ring around OK may be the start of a
    // circle or of a swipe; until that is clear its scrolling is held back.
    private var maybeCircle = false
    private var winding = false      // the pad is a dial now
    private var lastAngle = 0f
    private var arc = 0f             // how far round the finger has gone, in radians, with its sign
    private var path = 0f            // how far the finger has travelled
    private var nearest = 0f
    private var furthest = 0f
    private var heldDx = 0f
    private var heldDy = 0f
    private var dial = 0f            // how far the dial is turned, in degrees
    private var notchAt = 0f
    private var turnedAt = 0L
    private var pace = 0f            // degrees a second, smoothed
    private var woundAt = ""
    private var woundOf = ""
    private var woundPart = 0f
    private val knobBody = Paint(Paint.ANTI_ALIAS_FLAG)
    private val okBody = Paint(Paint.ANTI_ALIAS_FLAG)
    private val okFace = Paint(Paint.ANTI_ALIAS_FLAG)
    private val hollow = Paint(Paint.ANTI_ALIAS_FLAG)
    private val knobFace = Paint(Paint.ANTI_ALIAS_FLAG)
    private val dialPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND }
    private var grabY = 0f
    private var grabAt = 0f
    private var ticked = 0f
    private var flash: Tap? = null   // the part that lights up for a moment after a tap

    private val longPress = Runnable {
        wentBack = true
        haptics.heavy()
        onBack?.invoke()
        invalidate()
    }
    private val unflash = Runnable { flash = null; invalidate() }

    /** As tall as it is wide, plus the room for its shadow, or as much of that as fits. */
    override fun onMeasure(widthSpec: Int, heightSpec: Int) {
        val w = MeasureSpec.getSize(widthSpec)
        var h = w + (SHADOW_ROOM * density).toInt()
        if (MeasureSpec.getMode(heightSpec) != MeasureSpec.UNSPECIFIED) h = min(h, MeasureSpec.getSize(heightSpec) - (tray?.measuredHeight ?: 0))
        setMeasuredDimension(w, h)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        super.onLayout(changed, left, top, right, bottom)
        place()
    }

    /** The room left over above or below the pad. */
    private fun room() = (whole() - trayHeight()).coerceAtLeast(0f)

    /** How far the pad could go if the tray were not there. */
    private fun whole() = (((parent as? View)?.height ?: 0) - height).coerceAtLeast(0).toFloat()
    private fun trayHeight() = (tray?.height ?: 0).toFloat()
    private fun top() = if (trayAbove) trayHeight() else 0f
    private fun trayAt() = if (trayAbove) 0f else ((parent as? View)?.height ?: 0) - trayHeight()

    private fun place() {
        if (moving) return
        translationY = top() + position * room()
        tray?.let { it.animate().cancel(); it.translationY = trayAt() }
    }

    /** The pad passed the middle: the tray slides to the other side of it. */
    private fun swap(above: Boolean) {
        trayAbove = above   // place() leaves things alone while the pad is being dragged
        tray?.animate()?.translationY(trayAt())?.setDuration(200)?.setInterpolator(android.view.animation.DecelerateInterpolator())?.start()
        haptics.heavy()
    }

    private fun onGrip(x: Float, y: Float) = x > width - GRIP * density && y < GRIP * density

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        cx = w / 2f
        bottom = h - SHADOW_ROOM * density
        cy = bottom / 2f
        middle = min(w.toFloat(), bottom) * 0.2f

        surface.shader = LinearGradient(0f, 0f, 0f, bottom, 0xFF242D47.toInt(), 0xFF171D2F.toInt(), Shader.TileMode.CLAMP)
        surface.setShadowLayer(10 * density, 0f, 5 * density, 0x73000000)
        edge.strokeWidth = density
        edge.shader = LinearGradient(0f, 0f, 0f, bottom, 0xFF3D4970.toInt(), 0xFF1D2438.toInt(), Shader.TileMode.CLAMP)
        button.shader = LinearGradient(0f, cy - middle, 0f, cy + middle, 0xFF333E61.toInt(), 0xFF1F2742.toInt(), Shader.TileMode.CLAMP)
        button.setShadowLayer(9 * density, 0f, 5 * density, 0x80000000.toInt())
        val r = min(w.toFloat(), bottom) * 0.39f
        knobBody.shader = LinearGradient(0f, cy - r, 0f, cy + r, 0xFF2C3554.toInt(), 0xFF0D101B.toInt(), Shader.TileMode.CLAMP)
        knobBody.setShadowLayer(16 * density, 0f, 9 * density, 0xA6000000.toInt())
        okBody.shader = LinearGradient(0f, cy - middle, 0f, cy + middle, 0xFF2C3554.toInt(), 0xFF0D101B.toInt(), Shader.TileMode.CLAMP)
        okBody.setShadowLayer(11 * density, 0f, 6 * density, 0x99000000.toInt())
        okFace.shader = LinearGradient(0f, cy - middle, 0f, cy + middle, 0xFF3A4670.toInt(), 0xFF1D2440.toInt(), Shader.TileMode.CLAMP)
        knobFace.shader = LinearGradient(0f, cy - r, 0f, cy + r, 0xFF36426A.toInt(), 0xFF1A2036.toInt(), Shader.TileMode.CLAMP)
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = bottom
        val corner = 28 * density
        shape.set(0f, 0f, w, h)
        canvas.drawRoundRect(shape, corner, corner, surface)
        val half = density / 2
        shape.inset(half, half)
        canvas.drawRoundRect(shape, corner, corner, edge)

        // the grip in the top right corner: six dots, lit while the pad is being moved
        hint.color = if (moving) context.getColor(R.color.spark) else 0xFF5A6377.toInt()
        for (i in 0..1) for (j in 0..2) {
            canvas.drawCircle(w - (22 + i * 9) * density, (20 + j * 9) * density, 2 * density, hint)
        }
        hint.color = 0xFF5A6377.toInt()

        if (winding) { drawDial(canvas); return }

        // arrows at the four edges
        arrow.strokeWidth = 3 * density
        val s = 11 * density
        val inset = 46 * density
        chevronAt(canvas, cx, inset, 0f, s, flash == Tap.UP)
        chevronAt(canvas, w - inset, cy, 90f, s, flash == Tap.RIGHT)
        chevronAt(canvas, cx, h - inset, 180f, s, flash == Tap.DOWN)
        chevronAt(canvas, inset, cy, 270f, s, flash == Tap.LEFT)

        // OK in the middle
        // OK stands out from the pad, and sinks in for a moment when it is tapped
        if (windReady) {
            // There is a film on that it can wind, so OK becomes a knob, a little larger, with
            // two faint arrows on its face to show that it turns.
            knob(canvas, okSize(), false, context.getColor(R.color.spark), flash == Tap.OK)
            turnArrows(canvas, okSize() * 0.56f)
        } else {
            canvas.drawCircle(cx, cy, middle, if (flash == Tap.OK) pressed else button)
        }
        if (pointerOn || !windReady) {
            ring.strokeWidth = (if (pointerOn) 2f else 1f) * density
            ring.color = if (pointerOn) context.getColor(R.color.elec) else 0xFF46527A.toInt()
            canvas.drawCircle(cx, cy, if (windReady) okSize() + 3 * density else middle, ring)
        }
        label.color = context.getColor(if (pointerOn) R.color.elec else R.color.paper)
        label.textSize = middle * (if (windReady) 0.4f else 0.42f)
        canvas.drawText("OK", cx, cy - (label.descent() + label.ascent()) / 2, label)

        // while a finger is held, a circle with a back arrow grows over the middle
        if (touching && !dragging) {
            val held = ((System.currentTimeMillis() - downAt - HOLD_SHOWS_AFTER).toFloat() / (HOLD_MS - HOLD_SHOWS_AFTER)).coerceAtMost(1f)
            if (held > 0f) {
                if (!holdShown) { holdShown = true; haptics.tick() }
                val grow = 1f - (1f - held) * (1f - held)          // fast at first, settling as it fills
                val r = middle * (0.25f + 0.75f * grow)
                hold.alpha = (255 * (0.35f + 0.65f * held)).toInt()
                canvas.drawCircle(cx, cy, r, hold)
                backArrow.strokeWidth = r * 0.11f
                val a = r * 0.36f
                chevron.reset()
                chevron.moveTo(cx + a, cy)
                chevron.lineTo(cx - a, cy)
                chevron.moveTo(cx - a * 0.1f, cy - a * 0.9f)
                chevron.lineTo(cx - a, cy)
                chevron.lineTo(cx - a * 0.1f, cy + a * 0.9f)
                canvas.drawPath(chevron, backArrow)
            }
            if (!wentBack) postInvalidateOnAnimation()
        }

        hint.textSize = 12 * density
        if (h > 300 * density) canvas.drawText(context.getString(if (windReady) R.string.pad_hint_wind else R.string.pad_hint), cx, h - 12 * density, hint)
    }

    private fun chevronAt(canvas: Canvas, x: Float, y: Float, turn: Float, s: Float, bright: Boolean) {
        canvas.save()
        canvas.rotate(turn, x, y)
        chevron.reset()
        chevron.moveTo(x - s, y + s * 0.55f)
        chevron.lineTo(x, y - s * 0.55f)
        chevron.lineTo(x + s, y + s * 0.55f)
        arrow.color = context.getColor(if (bright) R.color.paper else R.color.grey)
        canvas.drawPath(chevron, arrow)
        canvas.restore()
    }

    /** Which part a tap lands on. The pad is cut along its diagonals, so it works whatever its shape. */
    private fun partAt(x: Float, y: Float): Tap {
        if (hypot(x - cx, y - cy) <= okSize() * 1.1f) return Tap.OK
        val nx = (x - cx) / width
        val ny = (y - cy) / bottom
        return if (abs(nx) > abs(ny)) (if (nx > 0) Tap.RIGHT else Tap.LEFT) else (if (ny > 0) Tap.DOWN else Tap.UP)
    }

    override fun onTouchEvent(e: MotionEvent): Boolean {
        when (e.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                if (onGrip(e.x, e.y)) {
                    moving = true
                    grabY = e.rawY
                    grabAt = translationY
                    ticked = translationY
                    parent.requestDisallowInterceptTouchEvent(true)
                    haptics.tick()
                    invalidate()
                    return true
                }
                downX = e.x; downY = e.y; lastX = e.x; lastY = e.y
                downAt = System.currentTimeMillis()
                touching = true; dragging = false; wentBack = false; holdShown = false; scrolled = 0f
                val away = hypot(e.x - cx, e.y - cy)
                // anywhere outside OK will do as a start, out to the corners of the pad
                maybeCircle = windReady && away > okSize() * 0.8f
                winding = false
                lastAngle = atan2(e.y - cy, e.x - cx)
                arc = 0f; path = 0f; nearest = away; furthest = away; heldDx = 0f; heldDy = 0f
                parent.requestDisallowInterceptTouchEvent(true)
                postDelayed(longPress, HOLD_MS)
            }
            MotionEvent.ACTION_MOVE -> {
                if (moving) {
                    translationY = (grabAt + e.rawY - grabY).coerceIn(0f, whole())
                    // a tick for each stretch it travels, and the tray changes sides at the middle
                    if (abs(translationY - ticked) > MOVE_TICK * density) { ticked = translationY; haptics.tick() }
                    val middle = whole() / 2f
                    if (!trayAbove && translationY > middle + SWAP_PLAY * density) swap(true)
                    else if (trayAbove && translationY < middle - SWAP_PLAY * density) swap(false)
                    return true
                }
                if (!dragging && !wentBack && hypot(e.x - downX, e.y - downY) > slop) {
                    dragging = true
                    removeCallbacks(longPress)
                }
                if (winding || maybeCircle) {
                    val away = hypot(e.x - cx, e.y - cy)
                    val angle = atan2(e.y - cy, e.x - cx)
                    var turn = angle - lastAngle
                    if (turn > PI) turn -= 2 * PI.toFloat() else if (turn < -PI) turn += 2 * PI.toFloat()
                    lastAngle = angle
                    if (winding) {
                        if (away > middle * 0.35f) turned(Math.toDegrees(turn.toDouble()).toFloat())   // right at the middle the angle jumps about
                        lastX = e.x; lastY = e.y
                        return true
                    }
                    arc += turn
                    path += hypot(e.x - lastX, e.y - lastY)
                    nearest = min(nearest, away); furthest = max(furthest, away)
                    // A circle drawn by a thumb is far from true: it may be twice as far from the middle at one
                    // place as at another. A straight swipe that gets this far round has moved much further out.
                    val round = furthest - nearest < (furthest + nearest) * ROUND
                    if (abs(arc) > CIRCLE_AFTER && round) {
                        // a circle: the pad becomes a dial, and what was held back is dropped
                        winding = true; maybeCircle = false; dragging = true
                        removeCallbacks(longPress)
                        dial = 0f; notchAt = 0f; pace = 0f; turnedAt = SystemClock.uptimeMillis()
                        woundAt = ""; woundOf = ""
                        haptics.heavy()
                        invalidate()
                        lastX = e.x; lastY = e.y
                        return true
                    }
                    if (!round || path > furthest * 2.5f) maybeCircle = false   // a swipe after all: what was held back goes out below
                }
                if (dragging) {
                    // like dragging the page itself: finger up, page moves up
                    val k = SCROLL_GAIN / density
                    if (maybeCircle) { heldDx -= (e.x - lastX) * k; heldDy -= (e.y - lastY) * k; lastX = e.x; lastY = e.y; return true }
                    if (heldDx != 0f || heldDy != 0f) { onScroll?.invoke(heldDx, heldDy); heldDx = 0f; heldDy = 0f }
                    onScroll?.invoke(-(e.x - lastX) * k, -(e.y - lastY) * k)
                    scrolled += hypot(e.x - lastX, e.y - lastY)
                    if (scrolled > SCROLL_TICK * density) { scrolled = 0f; haptics.tick() }
                }
                lastX = e.x; lastY = e.y
            }
            MotionEvent.ACTION_UP -> {
                if (moving) return drop()
                removeCallbacks(longPress)
                if (winding) { winding = false; onWindEnd?.invoke(); haptics.click() }
                else if (heldDx != 0f || heldDy != 0f) onScroll?.invoke(heldDx, heldDy)   // a short swipe that never became a circle
                maybeCircle = false
                if (!dragging && !wentBack) {
                    val part = partAt(downX, downY)
                    haptics.click()
                    onTap?.invoke(part)
                    flash = part
                    removeCallbacks(unflash)
                    postDelayed(unflash, 140)
                }
                touching = false
            }
            MotionEvent.ACTION_CANCEL -> {
                if (moving) return drop()
                removeCallbacks(longPress)
                if (winding) { winding = false; onWindEnd?.invoke() }
                maybeCircle = false
                touching = false
            }
        }
        invalidate()
        return true
    }

    /**
     * The dial turned by this many degrees. Each notch is a tick under the finger. A slow
     * turn winds about a second a notch, for finding the exact place; the faster it is
     * turned the more each degree is worth, up to minutes for a quick spin.
     */
    private fun turned(degrees: Float) {
        val now = SystemClock.uptimeMillis()
        val dt = (now - turnedAt).coerceIn(1, 200) / 1000f
        turnedAt = now
        pace += (abs(degrees) / dt - pace) * 0.25f
        val gear = (pace / SLOW_TURN).coerceIn(1f, 6f)
        onWind?.invoke(degrees * SECONDS_A_DEGREE * gear * gear)
        dial += degrees
        if (abs(dial - notchAt) >= NOTCH) { notchAt = dial; haptics.tick() }
        invalidate()
    }

    /** How big OK is drawn, and how far out a tap still counts as OK. */
    private fun okSize() = if (windReady) middle * 1.25f else middle

    /** Two faint curved arrows on the face of the knob, either side of OK, chasing each other round. */
    private fun turnArrows(canvas: Canvas, r: Float) {
        dialPaint.strokeWidth = 1.6f * density
        dialPaint.color = 0x52F5F1E8
        shape.set(cx - r, cy - r, cx + r, cy + r)
        val s = 4 * density
        for (middleOf in floatArrayOf(0f, 180f)) {
            canvas.drawArc(shape, middleOf - 26f, 52f, false, dialPaint)
            canvas.save()
            canvas.rotate(middleOf + 26f, cx, cy)
            chevron.reset()
            chevron.moveTo(cx + r - s, cy - s)
            chevron.lineTo(cx + r, cy)
            chevron.lineTo(cx + r + s, cy - s)
            canvas.drawPath(chevron, dialPaint)
            canvas.restore()
        }
    }

    /**
     * A knob seen from above: a body with a shadow under it, ridges round its rim, a face
     * a little proud of the rim, and a dot in a small hollow that shows where it points.
     * The ridges and the dot turn with the dial. OK is drawn as one, small, so that it
     * looks like something to turn; while it is being turned it is drawn large.
     */
    private fun knob(canvas: Canvas, r: Float, large: Boolean, dot: Int, sunk: Boolean) {
        val k = if (large) 1f else 0.65f
        canvas.drawCircle(cx, cy, r, if (large) knobBody else okBody)
        canvas.save()
        canvas.rotate(dial, cx, cy)
        dialPaint.strokeWidth = (if (large) 2.4f else 1.8f) * density
        val ridges = if (large) 72 else 48
        for (n in 0 until ridges) {
            dialPaint.color = if (n % 2 == 0) 0xFF566493.toInt() else 0xFF0F1320.toInt()
            canvas.drawLine(cx, cy - r + 1.5f * density, cx, cy - r + 13 * k * density, dialPaint)
            canvas.rotate(360f / ridges, cx, cy)
        }
        canvas.restore()
        val face = r - 15 * k * density
        canvas.drawCircle(cx, cy, face, if (sunk) pressed else if (large) knobFace else okFace)
        ring.strokeWidth = density
        ring.color = 0xFF4A5680.toInt()
        canvas.drawCircle(cx, cy, face, ring)
        canvas.save()
        canvas.rotate(dial, cx, cy)
        val at = cy - face + 26 * k * density
        hollow.color = 0xFF0C0F1A.toInt()
        canvas.drawCircle(cx, at, 10 * k * density, hollow)
        hollow.color = dot
        canvas.drawCircle(cx, at, 6.5f * k * density, hollow)
        canvas.restore()
    }

    /**
     * The pad as a knob: a ridged rim that turns with the finger, a dot on its face that
     * shows where it points, an arc round the outside for how far through the film it
     * is, and the time in the middle.
     */
    private fun drawDial(canvas: Canvas) {
        val r = min(width.toFloat(), bottom) * 0.39f
        val spark = context.getColor(R.color.spark)
        // how far through the film it is
        val out = r + 18 * density
        dialPaint.strokeWidth = 5 * density
        dialPaint.color = 0xFF2A3350.toInt()
        canvas.drawCircle(cx, cy, out, dialPaint)
        dialPaint.color = spark
        shape.set(cx - out, cy - out, cx + out, cy + out)
        canvas.drawArc(shape, -90f, 360f * woundPart, false, dialPaint)

        knob(canvas, r, true, spark, false)

        label.color = context.getColor(R.color.paper)
        label.textSize = middle * (if (woundAt.length > 5) 0.34f else 0.44f)
        if (woundAt.isEmpty()) {
            label.textSize = middle * 0.3f
            canvas.drawText(context.getString(R.string.pad_wind), cx, cy - (label.descent() + label.ascent()) / 2, label)
        } else {
            canvas.drawText(woundAt, cx, cy + 2 * density, label)
            hint.textSize = 14 * density
            hint.color = context.getColor(R.color.grey)
            canvas.drawText(woundOf, cx, cy + middle * 0.42f, hint)
            hint.color = 0xFF5A6377.toInt()
        }
    }

    /** The pad was let go of: it stays where it is, and that is passed on to be remembered. */
    private fun drop(): Boolean {
        moving = false
        // it settles in the room it has on its side of the tray
        val room = room()
        val rest = translationY.coerceIn(top(), top() + room)
        position = if (room > 0f) (rest - top()) / room else position
        animate().translationY(rest).setDuration(160).start()
        haptics.click()
        onMoved?.invoke(position, trayAbove)
        invalidate()
        return true
    }

    private companion object {
        const val MOVE_TICK = 14f           // dp the pad travels between ticks while it is dragged
        const val SWAP_PLAY = 14f           // dp past the middle before the tray changes sides
        const val ROUND = 0.35f             // how uneven a circle may be: furthest less nearest, over their sum
        const val CIRCLE_AFTER = 1.1f       // radians round the middle before a touch counts as a circle
        const val NOTCH = 15f               // degrees between the dial's notches
        const val SLOW_TURN = 150f          // degrees a second: at this pace or slower the dial is in its finest gear
        const val SECONDS_A_DEGREE = 0.08f  // in the finest gear: about a second a notch, half a minute a turn
        const val SHADOW_ROOM = 12f         // dp below the pad for its shadow
        const val GRIP = 60f                // dp, the size of the corner that moves the pad
        const val HOLD_MS = 550L
        const val HOLD_SHOWS_AFTER = 180L   // short taps never show the ring
        const val SCROLL_GAIN = 3.2f        // pixels on the TV for each dp of finger travel
        const val SCROLL_TICK = 48f         // dp of finger travel between ticks while scrolling
    }
}
