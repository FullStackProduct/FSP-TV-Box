package au.com.fullstackproducts.tvbox

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator

/** Short buzzes so the remote can be used without looking at it. */
class Haptics(context: Context) {

    private val vibrator = context.getSystemService(Vibrator::class.java)

    /** A light tick: scrolling, a hold starting. */
    fun tick() = play(VibrationEffect.EFFECT_TICK, 8)

    /** A tap that did something. */
    fun click() = play(VibrationEffect.EFFECT_CLICK, 16)

    /** A hold that went through. */
    fun heavy() = play(VibrationEffect.EFFECT_HEAVY_CLICK, 32)

    private fun play(effect: Int, fallbackMs: Long) {
        val v = vibrator ?: return
        if (!v.hasVibrator()) return
        if (Build.VERSION.SDK_INT >= 29) v.vibrate(VibrationEffect.createPredefined(effect))
        else v.vibrate(VibrationEffect.createOneShot(fallbackMs, VibrationEffect.DEFAULT_AMPLITUDE))
    }
}
