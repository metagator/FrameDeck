# FrameDeck

Turn a YouTube link or a local video into timestamped screenshots. FrameDeck saves the images, contact sheets, a CSV index and a silent slideshow in one ZIP.

## Windows 10 and 11 · 64-bit

**[FrameDeck 2.1.0 for Windows](./FrameDeck.zip)** · Open the file and select **Download raw file**.

1. Right-click the downloaded ZIP and choose **Extract All**.
2. Open **FrameDeck.exe**. Keep the other files and folders alongside it.
3. Paste a YouTube link and click **Make ZIP**, or choose a video file from your device.
4. When **Save As** opens, choose a name and folder. Click **Show in folder** to find the result.

The default is 24 evenly spaced screenshots. To focus on a short movement, select **Change** before choosing a video. For example, set the range to 0:20 through 0:30 and the interval to 0.2 seconds for 50 samples. You can capture up to 240 images at a time.

## Inside an export

| Item | Contents |
| --- | --- |
| `frames/` | Individual JPEGs numbered in playback order |
| `sheets/` | Contact sheets with up to 12 timestamped images each |
| `frame-index.csv` | Times, dimensions and paths for each image |
| `Play.html` | Offline slideshow with speed controls. Extract the whole ZIP before opening it. |

## Requirements

The Windows build uses .NET Framework 4.6.2 or newer and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). This build is unsigned. Use footage you have permission to capture. Some live, protected or sign-in-only videos may be unavailable. Images are processed locally. YouTube playback requires an internet connection.

## Source

The [Windows application](./FrameDeck.cs) hosts the [browser interface and capture engine](./Browser). To rebuild, extract the Windows package and follow the compiler instructions in `Support/Build.txt` inside that package. The package includes the corresponding source and Microsoft WebView2 dependencies.

SHA-256 of the Windows ZIP

```text
d8f762e0bf7e3972d6fed3247d9d4a064a9b53d491cba0f4d43ef572a0f27fcd
```
