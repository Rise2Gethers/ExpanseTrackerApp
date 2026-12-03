import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { Platform } from "react-native";

export async function pickTextFile() {
  if (Platform.OS === "android") {
    // Read directly with the permission granted by the system picker.
    const result = await File.pickFileAsync({ multipleFiles: false });
    return result.canceled ? null : result.result.textSync();
  }

  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
  if (result.canceled) return null;
  const file = new File(result.assets[0].uri);
  try {
    return file.textSync();
  } finally {
    try {
      file.delete();
    } catch (error) {
      console.warn("Erro ao remover a cópia temporária do arquivo", error);
    }
  }
}
