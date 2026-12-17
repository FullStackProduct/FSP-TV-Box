#!/usr/bin/env python3
# The Bluetooth side of setting the box up from the phone. It offers one service
# with two values: the phone writes to one, and is told when the other changes.
# What goes through is not looked at here. box/bluetooth.js starts this script,
# and does the encryption and the messages.
#
#   python3 bluetooth.py <service uuid> <uuid the phone writes> <uuid the phone listens to>
#
# It talks to box/bluetooth.js in lines of text:
#   out   ready            the service is up and the box can be found
#         rx <mtu> <hex>   the phone wrote these bytes
#         listening 1|0    the phone started or stopped listening
#         error <text>     it could not start
#   in    tx <hex>         tell the phone these bytes
#
# Needs BlueZ, python3-dbus and python3-gi, which Raspberry Pi OS has.

import os
import sys

import dbus
import dbus.mainloop.glib
import dbus.service
from gi.repository import GLib

BLUEZ = 'org.bluez'
PROPERTIES = 'org.freedesktop.DBus.Properties'
ROOT = '/tvbox/setup'


def say(*words):
    print(*words, flush=True)


class Thing(dbus.service.Object):
    """Something BlueZ can ask about: it has one interface and a set of properties."""

    def __init__(self, bus, path, interface, properties):
        self.path = dbus.ObjectPath(path)
        self.interface = interface
        self.properties = properties
        super().__init__(bus, path)

    @dbus.service.method(PROPERTIES, in_signature='s', out_signature='a{sv}')
    def GetAll(self, interface):
        return self.properties

    @dbus.service.signal(PROPERTIES, signature='sa{sv}as')
    def PropertiesChanged(self, interface, changed, gone):
        pass


class Written(Thing):
    """The value the phone writes to."""

    def __init__(self, bus, path, service, uuid):
        super().__init__(bus, path, 'org.bluez.GattCharacteristic1', {
            'Service': service.path, 'UUID': uuid,
            'Flags': dbus.Array(['write', 'write-without-response'], signature='s')})

    @dbus.service.method('org.bluez.GattCharacteristic1', in_signature='aya{sv}')
    def WriteValue(self, value, options):
        say('rx', int(options.get('mtu', 23)), bytes(value).hex())


class Told(Thing):
    """The value the phone listens to."""

    def __init__(self, bus, path, service, uuid):
        super().__init__(bus, path, 'org.bluez.GattCharacteristic1', {
            'Service': service.path, 'UUID': uuid,
            'Flags': dbus.Array(['notify'], signature='s')})

    @dbus.service.method('org.bluez.GattCharacteristic1')
    def StartNotify(self):
        say('listening', 1)

    @dbus.service.method('org.bluez.GattCharacteristic1')
    def StopNotify(self):
        say('listening', 0)

    def tell(self, data):
        self.PropertiesChanged(self.interface, {'Value': dbus.Array(data, signature='y')}, [])


class Everything(dbus.service.Object):
    """The list of the above, which is how BlueZ learns what is offered."""

    def __init__(self, bus, things):
        self.things = things
        super().__init__(bus, ROOT)

    @dbus.service.method('org.freedesktop.DBus.ObjectManager', out_signature='a{oa{sa{sv}}}')
    def GetManagedObjects(self):
        return {thing.path: {thing.interface: thing.properties} for thing in self.things}


class Notice(Thing):
    """What the box sends out so a phone nearby can find it."""

    def __init__(self, bus, path, uuid):
        super().__init__(bus, path, 'org.bluez.LEAdvertisement1', {
            'Type': 'peripheral', 'ServiceUUIDs': dbus.Array([uuid], signature='s')})

    @dbus.service.method('org.bluez.LEAdvertisement1')
    def Release(self):
        pass


def main():
    service_uuid, written_uuid, told_uuid = sys.argv[1:4]
    dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
    bus = dbus.SystemBus()
    loop = GLib.MainLoop()

    def failed(error):
        say('error', str(error).replace('\n', ' '))
        loop.quit()

    objects = dbus.Interface(bus.get_object(BLUEZ, '/'), 'org.freedesktop.DBus.ObjectManager').GetManagedObjects()
    adapter = next((path for path, has in objects.items() if 'org.bluez.GattManager1' in has and 'org.bluez.LEAdvertisingManager1' in has), None)
    if adapter is None:
        say('error', 'no Bluetooth adapter')
        return 1
    there = bus.get_object(BLUEZ, adapter)
    dbus.Interface(there, PROPERTIES).Set('org.bluez.Adapter1', 'Powered', dbus.Boolean(True))

    service = Thing(bus, ROOT + '/service', 'org.bluez.GattService1', {'UUID': service_uuid, 'Primary': dbus.Boolean(True)})
    written = Written(bus, ROOT + '/service/written', service, written_uuid)
    told = Told(bus, ROOT + '/service/told', service, told_uuid)
    everything = Everything(bus, [service, written, told])
    notice = Notice(bus, ROOT + '/notice', service_uuid)

    def offered():
        dbus.Interface(there, 'org.bluez.LEAdvertisingManager1').RegisterAdvertisement(
            notice.path, {}, reply_handler=lambda: say('ready'), error_handler=failed)

    dbus.Interface(there, 'org.bluez.GattManager1').RegisterApplication(
        dbus.ObjectPath(ROOT), {}, reply_handler=offered, error_handler=failed)

    waiting = bytearray()

    def heard(fd, condition):
        data = os.read(fd, 65536)
        if not data:          # box/bluetooth.js has gone
            loop.quit()
            return False
        waiting.extend(data)
        while b'\n' in waiting:
            text, _, rest = bytes(waiting).partition(b'\n')
            waiting[:] = rest
            word, _, said = text.decode().strip().partition(' ')
            if word == 'tx':
                told.tell(bytes.fromhex(said))
        return True

    GLib.io_add_watch(sys.stdin.fileno(), GLib.IO_IN | GLib.IO_HUP, heard)
    loop.run()
    return 0


if __name__ == '__main__':
    sys.exit(main())
