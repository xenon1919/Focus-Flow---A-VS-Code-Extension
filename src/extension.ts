import * as vscode from 'vscode';

let timer: NodeJS.Timeout | null = null;
let timeLeft = 0;
let isWorkSession = true;
let pomodoroCount = 0;
let statusBarItem: vscode.StatusBarItem;
let soundPanel: vscode.WebviewPanel | null = null;

export function activate(context: vscode.ExtensionContext) {
    console.log('Focus Flow Extension is now active!');

    pomodoroCount = context.globalState.get('pomodoroCount', 0);

    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    statusBarItem.tooltip = "Pomodoro Timer (Focus Flow)";
    statusBarItem.show();
    updateStatusBar("Idle");

    // Start Timer
    let startCmd = vscode.commands.registerCommand('focusFlow.startTimer', async () => {
        if (timer) {
            vscode.window.showWarningMessage("Pomodoro timer is already running.");
            return;
        }

        const config = vscode.workspace.getConfiguration('focusFlow');
        const defaultWork = config.get<number>('workDuration', 25);
        const defaultBreak = config.get<number>('breakDuration', 5);

        // Ask if user wants custom time
        const choice = await vscode.window.showQuickPick(
            ["Use default times", "Set custom times"],
            { placeHolder: "Choose Pomodoro duration" }
        );

        let workMinutes = defaultWork;
        let breakMinutes = defaultBreak;

        if (choice === "Set custom times") {
            const workInput = await vscode.window.showInputBox({ prompt: "Enter work duration (minutes)", value: defaultWork.toString() });
            const breakInput = await vscode.window.showInputBox({ prompt: "Enter break duration (minutes)", value: defaultBreak.toString() });

            if (workInput && !isNaN(Number(workInput))) workMinutes = Number(workInput);
            if (breakInput && !isNaN(Number(breakInput))) breakMinutes = Number(breakInput);
        }

        timeLeft = (isWorkSession ? workMinutes : breakMinutes) * 60;
        updateStatusBar();

        vscode.window.showInformationMessage(`Starting ${isWorkSession ? "Work" : "Break"} session.`);

        timer = setInterval(async () => {
            timeLeft--;
            updateStatusBar();

            if (timeLeft <= 0) {
                clearInterval(timer!);
                timer = null;

                if (isWorkSession) {
                    pomodoroCount++;
                    context.globalState.update('pomodoroCount', pomodoroCount);

                    const today = new Date().toDateString();
                    let history = context.globalState.get<{ date: string, count: number }[]>('pomodoroHistory', []);
                    const todayEntry = history.find(h => h.date === today);

                    if (todayEntry) {
                        todayEntry.count++;
                    } else {
                        history.push({ date: today, count: 1 });
                    }
                    context.globalState.update('pomodoroHistory', history);

                    vscode.window.showInformationMessage(`Work session finished. Take a ${breakMinutes} minute break.`);
                } else {
                    vscode.window.showInformationMessage("Break finished. Time to start working again.");
                }

                playSound(context); // 🔔 Play notification sound
                isWorkSession = !isWorkSession;
                updateStatusBar("Idle");
            }
        }, 1000);
    });

    // Stop Timer
    let stopCmd = vscode.commands.registerCommand('focusFlow.stopTimer', () => {
        if (timer) {
            clearInterval(timer);
            timer = null;
            updateStatusBar("Stopped");
            vscode.window.showInformationMessage("Pomodoro timer stopped.");
        } else {
            vscode.window.showWarningMessage("No active timer.");
        }
    });

    // Show Dashboard
    let dashboardCmd = vscode.commands.registerCommand('focusFlow.showDashboard', () => {
        const panel = vscode.window.createWebviewPanel(
            'focusFlowDashboard',
            'Focus Flow Dashboard',
            vscode.ViewColumn.One,
            { enableScripts: true }
        );

        panel.webview.html = getDashboardContent(context, panel);
    });

    context.subscriptions.push(startCmd, stopCmd, dashboardCmd, statusBarItem);
}

export function deactivate() {
    if (timer) clearInterval(timer);
    if (statusBarItem) statusBarItem.dispose();
    if (soundPanel) soundPanel.dispose();
}

function updateStatusBar(customText?: string) {
    if (customText) {
        statusBarItem.text = `$(clock) ${customText}`;
        return;
    }

    const minutes = Math.floor(timeLeft / 60);
    const seconds = timeLeft % 60;
    const label = isWorkSession ? "Work" : "Break";
    statusBarItem.text = `$(clock) ${label}: ${minutes}:${seconds.toString().padStart(2, '0')}`;
}

// Play notification sound using hidden Webview
function playSound(context: vscode.ExtensionContext) {
    if (soundPanel) {
        soundPanel.dispose();
    }

    soundPanel = vscode.window.createWebviewPanel(
        'focusFlowSound',
        'Sound Player',
        { viewColumn: vscode.ViewColumn.Two, preserveFocus: true },
        { enableScripts: true }
    );

    soundPanel.webview.html = `
    <!DOCTYPE html>
    <html>
    <body>
        <audio autoplay>
            <source src="https://actions.google.com/sounds/v1/alarms/beep_short.ogg" type="audio/ogg">
        </audio>
    </body>
    </html>`;
    
    setTimeout(() => soundPanel?.dispose(), 3000); // auto-close after 3s
}

function getDashboardContent(context: vscode.ExtensionContext, panel: vscode.WebviewPanel) {
    let history = context.globalState.get<{ date: string, count: number }[]>('pomodoroHistory', []);

    const labels = history.map(h => h.date);
    const data = history.map(h => h.count);

    const scriptPath = vscode.Uri.joinPath(context.extensionUri, 'node_modules', 'chart.js', 'dist', 'chart.umd.js');
    const scriptUri = panel.webview.asWebviewUri(scriptPath);

    return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <title>Focus Flow Dashboard</title>
        <style>
            body { font-family: sans-serif; padding: 20px; }
            h2 { margin-bottom: 20px; }
            canvas { max-width: 600px; }
        </style>
    </head>
    <body>
        <h2>Pomodoro Statistics</h2>
        <canvas id="myChart" width="400" height="200"></canvas>
        <script src="${scriptUri}"></script>
        <script>
            const ctx = document.getElementById('myChart').getContext('2d');
            new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: ${JSON.stringify(labels)},
                    datasets: [{
                        label: 'Pomodoros Completed',
                        data: ${JSON.stringify(data)},
                        backgroundColor: 'rgba(54, 162, 235, 0.6)',
                        borderColor: 'rgba(54, 162, 235, 1)',
                        borderWidth: 1
                    }]
                },
                options: {
                    responsive: true,
                    scales: { y: { beginAtZero: true } }
                }
            });
        </script>
    </body>
    </html>`;
}
