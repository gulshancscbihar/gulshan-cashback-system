GULSHAN CUSTOMER CASHBACK SYSTEM

यह शुरुआती वेबसाइट प्रोजेक्ट है। इसे इंटरनेट पर होस्ट करने के बाद दीवार वाला एक स्थायी QR Code बनेगा।

चलाने का तरीका:
1. कंप्यूटर पर Node.js 18 या नया संस्करण इंस्टॉल करें।
2. इस फोल्डर में Terminal खोलें।
3. npm install चलाएं।
4. .env.example की कॉपी बनाकर उसका नाम .env रखें।
5. .env में ADMIN_PASSWORD और SESSION_SECRET बदलें।
6. BASE_URL में होस्ट होने के बाद वेबसाइट का HTTPS URL लिखें।
7. npm start चलाएं।
8. ग्राहक पेज: https://आपकी-वेबसाइट/scan
9. Admin पेज: https://आपकी-वेबसाइट/admin.html

दीवार पर QR:
- वेबसाइट चालू होने के बाद /api/qr खोलें। QR की image data response में मिलेगी।
- QR कोड /scan पेज पर ले जाएगा। BASE_URL सही सेट होना जरूरी है।

नियम:
- बिल ₹100 से अधिक होना चाहिए।
- ग्राहक की Request Pending रहेगी।
- Admin Accept करेगा तभी Approved Visit गिनी जाएगी।
- हर पांचवीं Approved Visit पर Cashback draw होगा।
- शुरुआती reward probability: ₹10=10%, ₹20=35%, ₹30=40%, ₹50=15%.
- हर पांचवीं विजिट पर नया draw होता है। इससे ₹20/₹30 ज्यादा और ₹10/₹50 कभी-कभी निकलेंगे।

महत्वपूर्ण:
- यह starter implementation है, लाइव इस्तेमाल से पहले hosting, HTTPS, नियमित backup, मजबूत admin password और सुरक्षा परीक्षण जरूरी हैं।
- ग्राहक द्वारा लिखी बिल राशि को Admin को असली बिल से मिलाना होगा।
- अभी SMS OTP, WhatsApp notification, bill photo upload, admin multi-user roles और cashback payout ledger शामिल नहीं हैं।
- ग्राहक की पहचान फिलहाल मोबाइल नंबर से होती है; फोन नंबर सत्यापन के लिए OTP जोड़ना बेहतर होगा।
- Cashback केवल Admin की स्वीकृति पर रिकॉर्ड होता है; ग्राहक को वास्तविक नकद/UPI भुगतान अलग से करके Admin रिकॉर्ड में दर्ज करना होगा।
