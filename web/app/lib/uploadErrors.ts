/** Why an upload was refused or stopped, in words: one entry per code the API can give. */
import type { Text } from "./i18n";

const NOT_A_KIND: Text = {
  en: "That file type cannot be filed. Accepted: PDF, images, text files, Word .docx, video and audio. The content decides, not the name.",
  hi: "यह फ़ाइल प्रकार दाखिल नहीं हो सकता। स्वीकार्य: पीडीएफ़, चित्र, टेक्स्ट फ़ाइलें, Word .docx, वीडियो व ऑडियो। निर्णय सामग्री से होता है, नाम से नहीं।",
  mr: "हा फाइल प्रकार दाखल करता येत नाही. स्वीकार्य: पीडीएफ, चित्रे, टेक्स्ट फाइल, Word .docx, व्हिडिओ व ऑडिओ. निर्णय मजकुरावरून होतो, नावावरून नाही.",
};
const PICK_AGAIN: Text = {
  en: "That upload has ended. Choose the file again to start a new one.",
  hi: "वह अपलोड समाप्त हो चुका है। नया आरंभ करने के लिए फ़ाइल फिर चुनें।",
  mr: "ते अपलोड संपले आहे. नवीन सुरू करण्यासाठी फाइल पुन्हा निवडा.",
};

export const UPLOAD_ERROR_TEXT: Record<string, Text> = {
  content_is_not_pdf: NOT_A_KIND,
  unsupported_image_format: {
    en: "That photo could not be decoded. Export it from the phone as JPEG, then upload that.",
    hi: "वह फ़ोटो पढ़ा नहीं जा सका। फ़ोन से JPEG के रूप में निकालकर वह अपलोड करें।",
    mr: "तो फोटो वाचता आला नाही. फोनमधून JPEG म्हणून काढा आणि तो अपलोड करा.",
  },
  unsupported_office_format: {
    en: "Only Word .docx is accepted. Save .doc, spreadsheets and presentations as PDF, then upload the PDF.",
    hi: "केवल Word .docx स्वीकार्य है। .doc, स्प्रेडशीट व प्रस्तुति को पीडीएफ़ में सहेजकर अपलोड करें।",
    mr: "फक्त Word .docx स्वीकारले जाते. .doc, स्प्रेडशीट व सादरीकरणे पीडीएफ म्हणून जतन करा आणि ती पीडीएफ अपलोड करा.",
  },
  exceeds_upload_limit: {
    en: "The file is larger than this system accepts (2 GB).",
    hi: "फ़ाइल इस प्रणाली की सीमा (2 जीबी) से बड़ी है।",
    mr: "फाइल या प्रणालीच्या मर्यादेपेक्षा (2 जीबी) मोठी आहे.",
  },
  exceeds_page_limit: {
    en: "The document has more than 200 pages. Split it, then upload the parts.",
    hi: "दस्तावेज़ में 200 से अधिक पृष्ठ हैं। उसे भागों में बाँटकर अपलोड करें।",
    mr: "दस्तऐवजात 200 पेक्षा जास्त पाने आहेत. त्याचे भाग करून अपलोड करा.",
  },
  exceeds_pixel_limit: {
    en: "The image is larger than 80 megapixels. Save it smaller, then upload that.",
    hi: "चित्र 80 मेगापिक्सेल से बड़ा है। उसे छोटे आकार में सहेजकर अपलोड करें।",
    mr: "चित्र 80 मेगापिक्सेलपेक्षा मोठे आहे. ते लहान आकारात जतन करून अपलोड करा.",
  },
  exceeds_size_limit: {
    en: "The file is too large to be prepared for reading.",
    hi: "फ़ाइल इतनी बड़ी है कि उसे पढ़ने के लिए तैयार नहीं किया जा सकता।",
    mr: "वाचनासाठी तयार करण्यास फाइल खूप मोठी आहे.",
  },
  encrypted_pdf: {
    en: "The PDF needs a password to open, so it cannot be read.",
    hi: "पीडीएफ़ खोलने के लिए पासवर्ड चाहिए, इसलिए उसे पढ़ा नहीं जा सकता।",
    mr: "पीडीएफ उघडण्यासाठी पासवर्ड लागतो, म्हणून ती वाचता येत नाही.",
  },
  pdf_could_not_be_parsed: {
    en: "The file could not be opened. It may be damaged.",
    hi: "फ़ाइल खोली नहीं जा सकी। वह क्षतिग्रस्त हो सकती है।",
    mr: "फाइल उघडता आली नाही. ती खराब झालेली असू शकते.",
  },
  active_content_survived_sanitisation: {
    en: "The file holds active content that could not be removed, so it was refused.",
    hi: "फ़ाइल में सक्रिय सामग्री है जो हटाई नहीं जा सकी, इसलिए अस्वीकार की गई।",
    mr: "फाइलमधील सक्रिय मजकूर काढता आला नाही, म्हणून ती नाकारली.",
  },
  parser_stopped: {
    en: "The file could not be prepared for reading: checking it took too long or stopped. Save it again as a PDF, then upload that.",
    hi: "फ़ाइल पढ़ने के लिए तैयार नहीं हो सकी: उसकी जाँच में बहुत समय लगा या वह रुक गई। उसे फिर से पीडीएफ़ में सहेजकर अपलोड करें।",
    mr: "फाइल वाचनासाठी तयार करता आली नाही: तिच्या तपासणीला खूप वेळ लागला किंवा ती थांबली. ती पुन्हा पीडीएफ म्हणून जतन करून अपलोड करा.",
  },
  empty_upload: { en: "The file is empty.", hi: "फ़ाइल खाली है।", mr: "फाइल रिकामी आहे." },
  input: {
    en: "That request looked wrong. Check the case and the file, then try again.",
    hi: "अनुरोध ठीक नहीं था। मामला व फ़ाइल जाँचकर फिर प्रयास करें।",
    mr: "विनंती योग्य नव्हती. प्रकरण व फाइल तपासून पुन्हा प्रयत्न करा.",
  },
  not_found: {
    en: "This case is not open to you for filing. Clearance does not open a case: your post, or a designation on it, does.",
    hi: "इस मामले में दस्तावेज़ दाखिल करना आपके लिए खुला नहीं है। मामला आपके पद या उस पर नामांकन से खुलता है।",
    mr: "हे प्रकरण दाखल करण्यासाठी तुम्हाला खुले नाही. प्रकरण तुमच्या पदामुळे किंवा त्यावरील नेमणुकीमुळे उघडते.",
  },
  post_may_not: {
    en: "Your post reads this case and does not file into it. A writer, investigating officer or station house officer does.",
    hi: "आपका पद यह मामला पढ़ता है, इसमें दाखिल नहीं करता। लेखक, जाँच अधिकारी या थाना प्रभारी करते हैं।",
    mr: "तुमचे पद हे प्रकरण वाचते, त्यात दाखल करत नाही. लेखनिक, तपास अधिकारी किंवा ठाणे प्रभारी अधिकारी दाखल करतात.",
  },
  viewing_as_read_only: {
    en: "You are viewing as someone else, which is read-only. Stop viewing (the banner at the top) to make changes.",
    hi: "आप किसी और के रूप में देख रहे हैं, जिसमें केवल पढ़ा जा सकता है। बदलाव के लिए ऊपर की पट्टी से इसे बंद करें।",
    mr: "तुम्ही दुसऱ्या व्यक्तीच्या नजरेतून पाहत आहात; हे केवळ वाचनासाठी आहे. बदल करण्यासाठी वरील पट्टीतून ते थांबवा.",
  },
  session: {
    en: "Your session has ended. Sign in again, then choose the same file here: the upload continues from where it stopped.",
    hi: "आपका सत्र समाप्त हो गया है। फिर से साइन इन करें और यहाँ वही फ़ाइल चुनें: अपलोड वहीं से आगे बढ़ेगा।",
    mr: "तुमचे सत्र संपले आहे. पुन्हा साइन इन करा आणि येथे तीच फाइल निवडा: अपलोड थांबले तेथून पुढे सुरू होईल.",
  },
  rate: {
    en: "Too many requests in a short time. Wait a minute, then try again.",
    hi: "कम समय में बहुत अधिक अनुरोध। एक मिनट रुककर फिर प्रयास करें।",
    mr: "कमी वेळात खूप विनंत्या झाल्या. एक मिनिट थांबून पुन्हा प्रयत्न करा.",
  },
  connection_lost: {
    en: "The connection did not come back. What was sent is kept on the server: press Resume when you are online.",
    hi: "संपर्क वापस नहीं आया। जो भेजा जा चुका है वह सर्वर पर सुरक्षित है: ऑनलाइन होने पर \"फिर जारी करें\" दबाएँ।",
    mr: "जोडणी परत आली नाही. जे पाठवले गेले ते सर्व्हरवर ठेवले आहे: ऑनलाइन आल्यावर \"पुढे सुरू करा\" दाबा.",
  },
  chunk_failed: {
    en: "One part of the file kept failing. What was sent is kept: press Resume to try again.",
    hi: "फ़ाइल का एक भाग बार-बार विफल हुआ। जो भेजा गया वह सुरक्षित है: \"फिर जारी करें\" दबाएँ।",
    mr: "फाइलचा एक भाग वारंवार अयशस्वी झाला. जे पाठवले गेले ते ठेवले आहे: \"पुढे सुरू करा\" दाबा.",
  },
  upload_busy: {
    en: "The server is still working on this upload. Wait a moment, then try again.",
    hi: "सर्वर अभी इस अपलोड पर काम कर रहा है। थोड़ा रुककर फिर प्रयास करें।",
    mr: "सर्व्हर अजून या अपलोडवर काम करत आहे. थोडे थांबून पुन्हा प्रयत्न करा.",
  },
  upload_damaged: {
    en: "What the server holds did not match what was sent, more than once. Press Resume to send it again.",
    hi: "सर्वर पर जो है वह भेजी गई फ़ाइल से एक से अधिक बार मेल नहीं खाया। फिर भेजने के लिए \"फिर जारी करें\" दबाएँ।",
    mr: "सर्व्हरवर जे आहे ते पाठवलेल्या फाइलशी एकापेक्षा जास्त वेळा जुळले नाही. पुन्हा पाठवण्यासाठी \"पुढे सुरू करा\" दाबा.",
  },
  not_same_file: {
    en: "This is not the file that was being sent. Choose that file again, or start over with this one.",
    hi: "यह वह फ़ाइल नहीं है जो भेजी जा रही थी। वही फ़ाइल फिर चुनें, या इससे नया अपलोड आरंभ करें।",
    mr: "पाठवली जात असलेली फाइल ही नाही. तीच फाइल पुन्हा निवडा, किंवा या फाइलने नव्याने सुरू करा.",
  },
  file_unreadable: {
    en: "The file could not be read from your device. It may have been moved or changed. Choose it again.",
    hi: "फ़ाइल आपके उपकरण से पढ़ी नहीं जा सकी। वह हटाई या बदली गई हो सकती है। उसे फिर चुनें।",
    mr: "तुमच्या उपकरणावरून फाइल वाचता आली नाही. ती हलवली किंवा बदलली गेली असावी. ती पुन्हा निवडा.",
  },
  too_many_open_uploads: {
    en: "You have too many unfinished uploads. Finish or discard one first.",
    hi: "आपके बहुत से अपलोड अधूरे हैं। पहले किसी एक को पूरा करें या हटाएँ।",
    mr: "तुमची खूप अपलोड अपूर्ण आहेत. आधी एक पूर्ण करा किंवा काढून टाका.",
  },
  not_enough_space: {
    en: "The server does not have room for this file. Tell your administrator.",
    hi: "सर्वर पर इस फ़ाइल के लिए जगह नहीं है। अपने प्रशासक को बताएँ।",
    mr: "सर्व्हरवर या फाइलसाठी जागा नाही. तुमच्या प्रशासकाला कळवा.",
  },
  upload_expired: PICK_AGAIN,
  upload_cancelled: PICK_AGAIN,
  upload_refused: PICK_AGAIN,
  unreachable: {
    en: "The server did not answer. Try again in a moment.",
    hi: "सर्वर ने उत्तर नहीं दिया। थोड़ी देर में फिर प्रयास करें।",
    mr: "सर्व्हरने उत्तर दिले नाही. थोड्या वेळाने पुन्हा प्रयत्न करा.",
  },
  needs_secure_page: {
    en: "This page was not opened over a secure (https) connection, so only files up to 25 MB can be sent from it.",
    hi: "यह पृष्ठ सुरक्षित (https) संपर्क से नहीं खुला है, इसलिए यहाँ से केवल 25 एमबी तक की फ़ाइल भेजी जा सकती है।",
    mr: "हे पान सुरक्षित (https) जोडणीवर उघडलेले नाही, म्हणून येथून फक्त 25 एमबीपर्यंतची फाइल पाठवता येते.",
  },
  // The small form, used where scripting is off (/actions/upload).
  form_limit: {
    en: "Without scripting this form takes files up to 25 MB. Larger ones, up to 2 GB, need scripting turned on.",
    hi: "स्क्रिप्टिंग के बिना यह फ़ॉर्म 25 एमबी तक की फ़ाइल लेता है। बड़ी फ़ाइलों (2 जीबी तक) के लिए स्क्रिप्टिंग चालू करें।",
    mr: "स्क्रिप्टिंगशिवाय हा फॉर्म 25 एमबीपर्यंतची फाइल घेतो. मोठ्या फाइलसाठी (2 जीबीपर्यंत) स्क्रिप्टिंग सुरू करा.",
  },
};

const REFUSED: Text = {
  en: "The upload was refused. Nothing was filed.",
  hi: "अपलोड अस्वीकार हुआ। कुछ दाखिल नहीं हुआ।",
  mr: "अपलोड नाकारले गेले. काहीही दाखल झाले नाही.",
};

export function uploadErrorText(code: string): Text {
  return UPLOAD_ERROR_TEXT[code.startsWith("post_may_not") ? "post_may_not" : code] ?? REFUSED;
}
