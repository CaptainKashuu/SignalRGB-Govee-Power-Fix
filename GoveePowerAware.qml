Item {
    anchors.fill: parent

    Column {
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        spacing: 12

        Text {
            text: "H6004 Power Aware"
            color: theme.primarytextcolor
            font.pixelSize: 20
            font.bold: true
        }

        Text {
            width: parent.width
            color: theme.secondarytextcolor
            wrapMode: Text.WordWrap
            text: "Experimental LAN integration. Enable LAN Control in Govee Home. Only H6004 bulbs are discovered; external power control is preserved when status replies are received."
        }

        Text {
            color: theme.secondarytextcolor
            text: service.controllers.length + " detected bulb(s)"
        }

        Repeater {
            model: service.controllers
            delegate: Text {
                property var bulb: model.modelData.obj
                color: theme.primarytextcolor
                text: bulb.name + " — " + (bulb.power === 1 ? "On" : bulb.power === 0 ? "Off" : "Waiting for status")
            }
        }
    }
}
