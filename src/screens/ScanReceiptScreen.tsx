import { useCallback, useRef, useState } from "react";
import { Alert, Linking, StyleSheet, View } from "react-native";
import {
  ActivityIndicator,
  Button,
  Icon,
  Surface,
  Text,
  useTheme,
} from "react-native-paper";
import { CameraView, useCameraPermissions } from "expo-camera";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { useSQLiteContext } from "expo-sqlite";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParams } from "../../App";
import {
  NfceError,
  parseNfcePage,
  parseNfceQr,
  type NfceQr,
} from "../utils/nfce";
import { findReceipt, type ReceiptDraft } from "../database/receipts";
import { displayDay } from "../utils/transactionDates";

// Tempo máximo esperando a página da Sefaz mostrar a nota.
const pageTimeout = 25000;

// Roda dentro da página da Sefaz: espera a nota aparecer e devolve o HTML
// para o app ler. Não clica nem preenche nada na página.
const readPageScript = `
(function () {
  var started = Date.now();
  function check() {
    var html = document.documentElement ? document.documentElement.outerHTML : "";
    var ready = /tabResult|Valor a pagar/i.test(html);
    if (ready || Date.now() - started > ${pageTimeout - 2000}) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ ready: ready, html: html }));
      return;
    }
    setTimeout(check, 500);
  }
  check();
})();
true;
`;

type Step =
  | { kind: "scan" }
  | { kind: "page"; qr: NfceQr }
  | { kind: "failed"; qr: NfceQr; message: string };

function allowedHost(url: string) {
  if (url === "about:blank") return true;
  try {
    return /(^|\.)fazenda\.rj\.gov\.br$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function ScanReceiptScreen({
  navigation,
}: NativeStackScreenProps<RootStackParams, "ScanReceipt">) {
  const theme = useTheme();
  const db = useSQLiteContext();
  const [permission, requestPermission] = useCameraPermissions();
  const [step, setStep] = useState<Step>({ kind: "scan" });
  const scanLock = useRef(false);
  const doneLock = useRef(false);

  const finish = useCallback(
    (draft: ReceiptDraft) => {
      if (doneLock.current) return;
      doneLock.current = true;
      if (draft.payment === "credit") {
        navigation.replace("NewCardPurchase", { receipt: draft });
      } else {
        navigation.replace("NewEntryScreen", {
          type: "expense",
          receipt: draft,
        });
      }
    },
    [navigation],
  );

  // Sem os dados da página: preenche só o que o QR traz.
  const fillManually = useCallback(
    (qr: NfceQr) =>
      finish({
        accessKey: qr.accessKey,
        cnpj: qr.cnpj,
        store: "",
        cents: 0,
        issuedAt: null,
        payment: "other",
        paymentLabel: "",
        items: [],
      }),
    [finish],
  );

  async function onScanned(data: string) {
    if (scanLock.current) return;
    scanLock.current = true;
    let qr: NfceQr;
    try {
      qr = parseNfceQr(data);
    } catch (error) {
      Alert.alert(
        "QR code não reconhecido",
        error instanceof NfceError ? error.message : "Tente novamente.",
        [{ text: "OK", onPress: () => (scanLock.current = false) }],
      );
      return;
    }
    const existing = await findReceipt(db, qr.accessKey);
    if (existing) {
      Alert.alert(
        "Nota já lançada",
        `Esta nota${existing.store ? ` de ${existing.store}` : ""}${
          existing.issuedAt ? `, de ${displayDay(existing.issuedAt)},` : ""
        } já foi lançada. Quer lançar de novo mesmo assim?`,
        [
          {
            text: "Cancelar",
            style: "cancel",
            onPress: () => (scanLock.current = false),
          },
          {
            text: "Lançar de novo",
            onPress: () => setStep({ kind: "page", qr }),
          },
        ],
      );
      return;
    }
    setStep({ kind: "page", qr });
  }

  function onMessage(qr: NfceQr, event: WebViewMessageEvent) {
    let html = "";
    try {
      html = String(JSON.parse(event.nativeEvent.data).html ?? "");
    } catch {
      html = "";
    }
    const receipt = parseNfcePage(html, qr);
    if (receipt) {
      finish({ ...receipt, accessKey: qr.accessKey });
    } else {
      setStep({
        kind: "failed",
        qr,
        message:
          "Não foi possível ler os dados da nota na página da Sefaz. Você pode tentar de novo ou preencher o valor manualmente.",
      });
    }
  }

  if (step.kind === "page") {
    const { qr } = step;
    return (
      <View style={styles.fill}>
        <WebView
          style={styles.fill}
          source={{ uri: qr.url }}
          originWhitelist={["https://*", "http://*"]}
          onShouldStartLoadWithRequest={({ url }) => allowedHost(url)}
          setSupportMultipleWindows={false}
          injectedJavaScript={readPageScript}
          onMessage={(event) => onMessage(qr, event)}
          onError={() =>
            setStep({
              kind: "failed",
              qr,
              message:
                "Não foi possível abrir a página da Sefaz. Confira a internet e tente de novo.",
            })
          }
        />
        <Surface style={styles.panel} elevation={3}>
          <View style={styles.row}>
            <ActivityIndicator />
            <Text variant="bodyMedium" style={styles.flex}>
              Lendo a nota na Sefaz-RJ…
            </Text>
          </View>
          <Button onPress={() => fillManually(qr)}>
            Preencher manualmente
          </Button>
        </Surface>
      </View>
    );
  }

  if (step.kind === "failed") {
    const { qr, message } = step;
    return (
      <View
        style={[styles.center, { backgroundColor: theme.colors.background }]}
      >
        <Icon
          source="receipt-text-remove-outline"
          size={48}
          color={theme.colors.error}
        />
        <Text variant="bodyLarge" style={styles.message}>
          {message}
        </Text>
        <Button mode="contained" onPress={() => setStep({ kind: "page", qr })}>
          Tentar de novo
        </Button>
        <Button mode="outlined" onPress={() => fillManually(qr)}>
          Preencher manualmente
        </Button>
      </View>
    );
  }

  if (!permission) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View
        style={[styles.center, { backgroundColor: theme.colors.background }]}
      >
        <Icon source="camera-outline" size={48} color={theme.colors.primary} />
        <Text variant="bodyLarge" style={styles.message}>
          Para ler o QR code da nota fiscal, o app precisa usar a câmera.
        </Text>
        {permission.canAskAgain ? (
          <Button mode="contained" onPress={requestPermission}>
            Permitir câmera
          </Button>
        ) : (
          <Button mode="contained" onPress={() => Linking.openSettings()}>
            Abrir configurações
          </Button>
        )}
      </View>
    );
  }

  return (
    <View style={styles.fill}>
      <CameraView
        style={styles.fill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={({ data }) => void onScanned(data)}
      />
      <View pointerEvents="none" style={styles.overlay}>
        <View style={styles.frame} />
      </View>
      <Surface style={styles.panel} elevation={3}>
        <Text variant="bodyMedium">
          Aponte a câmera para o QR code da nota fiscal (NFC-e). Por enquanto,
          só notas do Rio de Janeiro.
        </Text>
      </Surface>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 16,
  },
  message: { textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  panel: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 32,
    padding: 16,
    borderRadius: 16,
    gap: 8,
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  frame: {
    width: 240,
    height: 240,
    borderWidth: 3,
    borderColor: "#FFFFFF",
    borderRadius: 16,
  },
});
