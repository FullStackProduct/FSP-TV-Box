package au.com.fullstackproducts.tvbox

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * Turns the phone's movement into pointer movement.
 *
 * The gyroscope says how fast the phone is turning around its own three axes.
 * Left and right is the turn around "up", which is found from gravity, so it
 * works whether the phone lies flat or is held upright. Up and down is the turn
 * around the phone's short axis.
 */
class Motion(context: Context, private val onMove: (dx: Float, dy: Float) -> Unit) : SensorEventListener {

    private val sensors = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val gyro: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    private val gravitySensor: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_GRAVITY)
        ?: sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

    private val gravity = floatArrayOf(0f, 0f, 9.8f)
    private var last = 0L

    /** While true the pointer stays put, so the hand can be brought back to the middle. */
    var paused = false
    var speed = 1f

    val available get() = gyro != null

    fun start() {
        last = 0
        sensors.registerListener(this, gyro, SensorManager.SENSOR_DELAY_GAME)
        sensors.registerListener(this, gravitySensor, SensorManager.SENSOR_DELAY_UI)
    }

    fun stop() = sensors.unregisterListener(this)

    override fun onSensorChanged(e: SensorEvent) {
        if (e.sensor.type != Sensor.TYPE_GYROSCOPE) {
            for (i in 0..2) gravity[i] = gravity[i] * 0.9f + e.values[i] * 0.1f
            return
        }
        val dt = if (last == 0L) 0f else ((e.timestamp - last) / 1e9f).coerceAtMost(0.05f)
        last = e.timestamp
        if (paused || dt == 0f) return

        val (wx, wy, wz) = e.values                        // radians a second
        val g = sqrt(gravity[0] * gravity[0] + gravity[1] * gravity[1] + gravity[2] * gravity[2]).coerceAtLeast(0.1f)
        var yaw = Math.toDegrees(((wx * gravity[0] + wy * gravity[1] + wz * gravity[2]) / g).toDouble()).toFloat()
        var pitch = Math.toDegrees(wx.toDouble()).toFloat()
        if (abs(yaw) < STILL) yaw = 0f
        if (abs(pitch) < STILL) pitch = 0f
        if (yaw != 0f || pitch != 0f) onMove(-yaw * dt * GAIN * speed, -pitch * dt * GAIN * speed)
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

    private companion object {
        const val GAIN = 34f      // pixels, on a screen 1920 wide, for each degree turned
        const val STILL = 0.7f    // degrees a second below which the phone counts as still
    }
}
