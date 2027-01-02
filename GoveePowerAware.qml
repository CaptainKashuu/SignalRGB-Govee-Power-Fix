Item {
    anchors.fill: parent

    Column {
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        spacing: 12

        Text {
            text: "Govee Power Aware"
            color: theme.primarytextcolor
            font.pixelSize: 20
            font.bold: true
        }

        Text {
            width: parent.width
            color: theme.secondarytextcolor
            wrapMode: Text.WordWrap
            text: "Experimental LAN integration. Enable LAN Control in Govee Home. H6004 uniform color with black-frame protection and shutdown color restore; H619Z segmented streaming. Both are gated by LAN power status."
        }

        Text {
            color: theme.secondarytextcolor
            text: service.controllers.length + " detected device(s)"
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
